# BloodLink

When a hospital runs short of a blood type, compatible, eligible donors nearby are alerted within minutes.
This is an EMSI Casablanca PFA (2026–2027), built as Node.js/TypeScript microservices.
See the [cahier des charges](docs/Cahier_des_charges_BloodLink_v2.pdf) and the [plan](docs/PLAN.md).

## Repository layout

```
packages/
  domain/        blood compatibility, eligibility, stock and geo rules (pure TS, fully tested)
  events/        event catalog (zod) + RabbitMQ EventBus with DLQ and idempotency
  common/        service app factory, logging, correlation id, auth context, resilient HTTP client, metrics
services/
  api-gateway/   single entry point: Keycloak JWT check, routing, rate limiting
  donor-service/ donor profile, availability, radius, donation history (Postgres + PostGIS, Prisma)
  inventory-service/ centres, stock per blood type, thresholds, stock.low (Postgres, Prisma)
  request-service/ urgent requests, donor responses, confirmation, auto-close, stock.low suggestions
apps/
  web/           React + Vite + Tailwind app: donor, centre agent and admin screens (FR/AR, RTL)
infra/
  docker-compose.yml, keycloak realm, postgres init, jenkins/Jenkinsfile
docs/            cahier des charges, plan, event catalog
legacy/          first prototype (monolith, SQLite): reference only, not maintained
```

Planned next: matching and notification (S3), reward (S4).

## Prerequisites

- Node.js ≥ 20 (22 recommended) and npm
- Docker Desktop (allocate at least 6 GB of RAM)

## Option A: run everything in Docker

Use this for demos, or to check that everything works together.

```bash
cp infra/.env.example infra/.env
docker compose -f infra/docker-compose.yml --env-file infra/.env up -d --build
```

| URL                    | What                                                   |
| ---------------------- | ------------------------------------------------------ |
| http://localhost:8000  | API gateway (the only entry point to the services)     |
| http://localhost:8080  | Keycloak (admin console: `admin` / `admin_dev`)        |
| http://localhost:15672 | RabbitMQ management UI (`bloodlink` / `bloodlink_dev`) |
| http://localhost:8025  | Mailpit: every email sent in dev lands here            |

## Option B: daily development

Run the infrastructure in Docker and all Node services plus the web app on your machine, with hot reload.
This uses no extra Docker images.

```bash
npm install                     # once, at the root (npm workspaces)
npm run build:packages          # build the shared packages (rerun after changing them)
npm run db:generate             # generate each service's Prisma client

# copy each .env.example to .env (services/*, apps/web)
for f in services/*/.env.example apps/web/.env.example; do cp -n "$f" "${f%.example}"; done

npm run infra:dev               # postgres, rabbitmq, keycloak, mailpit in Docker
npm run db:deploy               # apply migrations to donor_db, inventory_db, request_db
npm run dev                     # gateway + 3 services + web app, all with hot reload
npm run seed:dev                # (once the stack runs) test centre CRTS Casablanca-Settat + its agent login
```

| Process                              | URL                                 |
| ------------------------------------ | ----------------------------------- |
| Web app                              | http://localhost:5173               |
| API gateway                          | http://localhost:8000               |
| donor / inventory / request services | http://localhost:3001 / 3002 / 3003 |

- The Docker Postgres is published on **port 5433** on your machine, because a native PostgreSQL often already uses 5432.
- If you also started the stack with Option A, stop its `api-gateway` and `donor-service` containers first (`docker compose -f infra/docker-compose.yml stop api-gateway donor-service`), so ports and queues aren't shared.
- Services only publish ports in dev. In Docker, they are only reachable through the gateway.

**Centre agents:** self-registration in Keycloak gives the DONOR role. To make someone a centre agent, give them the `CENTER_AGENT` realm role in the Keycloak admin console (Users → user → Role mapping) until an admin screen exists. They then register their centre in the app, and an admin validates it.

**Until matching-service exists (Sprint 3):** requests are created but no donor is alerted (the app says so).

## Try it

Demo accounts (dev only), all with the password `BloodLink2026!`:
`donneur@bloodlink.ma` (DONOR), `centre@bloodlink.ma` (CENTER_AGENT), `admin@bloodlink.ma` (ADMIN).
After `npm run seed:dev`: `casablanca@bloodlink.ma` (CENTER_AGENT of the verified centre CRTS Casablanca-Settat, with stock). Add more centres in the `AGENCIES` list of [scripts/seed-dev.mjs](scripts/seed-dev.mjs).

```bash
# 1. Get a token (password grant is enabled for dev/Postman only)
TOKEN=$(curl -s -X POST http://localhost:8080/realms/bloodlink/protocol/openid-connect/token \
  -d grant_type=password -d client_id=bloodlink-web \
  -d username=donneur@bloodlink.ma -d 'password=BloodLink2026!' | node -pe 'JSON.parse(require("fs").readFileSync(0)).access_token')

# 2. Create the donor profile (consent is mandatory)
curl -s -X POST http://localhost:8000/api/donors/me -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"firstName":"Youssef","lastName":"El Amrani","bloodType":"O-","birthDate":"1996-04-12","sex":"M","weightKg":72,"city":"Rabat","location":{"lat":33.9716,"lng":-6.8498},"consent":true}'

# 3. Read it back, with eligibility
curl -s http://localhost:8000/api/donors/me -H "Authorization: Bearer $TOKEN"
```

The profile creation publishes `donor.updated` on RabbitMQ (see [docs/events.md](docs/events.md)).

## Donor API (through the gateway)

| Method | Path                          | Role  | Requirement                                  |
| ------ | ----------------------------- | ----- | -------------------------------------------- |
| POST   | `/api/donors/me`              | DONOR | D-01: create profile (consent required)      |
| GET    | `/api/donors/me`              | DONOR | profile + eligibility (B-01)                 |
| PATCH  | `/api/donors/me`              | DONOR | D-01: update profile                         |
| PATCH  | `/api/donors/me/availability` | DONOR | D-02: `available`, `alertRadiusKm` (5/10/20) |
| GET    | `/api/donors/me/donations`    | DONOR | D-03: donation history                       |

Errors always look like this: `{ "error": { "code", "message", "details?", "correlationId" } }`.

## How a service is built

Every service follows the donor-service template:

- `createServiceApp()` from `@bloodlink/common` provides the correlation id, JSON logs, `req.user` from gateway headers, `/health`, `/health/ready`, `/metrics` and uniform errors.
- `routes.ts` (HTTP + zod validation) → `service.ts` (business logic, publishes events) → `model.ts` (repository interface) → `prismaRepository.ts` (database).
- `consumers.ts` subscribes to events, using `PrismaIdempotencyStore`.
- Tests use the in-memory repository (`testing.ts`) with supertest. No database is needed.
- Calls to other services go through `ResilientClient`: 2.5 s timeout, retries with backoff, and an opossum circuit breaker with a fallback.
- The Docker image comes from the shared `Dockerfile.service` (`--build-arg SERVICE=<name>`). Prisma migrations are applied when the container starts.

**Security rule:** the gateway strips any incoming `x-user-*` header and sets them itself after verifying the JWT. A service must never publish its port outside the Docker network in production.

## Scripts

| Command                           | What                                   |
| --------------------------------- | -------------------------------------- |
| `npm test`                        | Jest in every workspace, with coverage |
| `npm run lint` / `npm run format` | ESLint / Prettier                      |
| `npm run build`                   | build packages, then services          |
| `npm run infra:up` / `infra:down` | start/stop the compose stack           |

CI: [`infra/jenkins/Jenkinsfile`](infra/jenkins/Jenkinsfile) runs install, lint, build, test, SonarQube and the Docker images.

## Production notes

Only environment variables change (`DATABASE_URL`, `RABBITMQ_URL`, `KEYCLOAK_ISSUER`, …):

- Remove the dev-only published ports (postgres, rabbitmq 5672) and put HTTPS in front of the gateway and Keycloak.
- Run Keycloak with `start` instead of `start-dev`, and disable direct access grants on `bloodlink-web`.
- Postgres and RabbitMQ can move to managed services (PostGIS required) to save RAM on the server.
