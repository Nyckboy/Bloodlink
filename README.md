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
infra/
  docker-compose.yml, keycloak realm, postgres init, jenkins/Jenkinsfile
docs/            cahier des charges, plan, event catalog
legacy/          first prototype (monolith, SQLite): reference only, not maintained
```

Planned next: inventory-service and request-service (S2), then matching and notification (S3), then reward (S4), and the React app in `apps/web`.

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

Run the infrastructure in Docker and your own service on your machine, with hot reload.

```bash
npm install                     # once, at the root (npm workspaces)
npm run build:packages          # build the shared packages (rerun after changing them)

# start only the infrastructure you need
docker compose -f infra/docker-compose.yml up -d postgres rabbitmq keycloak mailpit

# donor-service on http://localhost:3001
cd services/donor-service
cp .env.example .env
npx prisma migrate deploy       # create the tables in donor_db
npm run dev

# gateway on http://localhost:8000, pointing at your local service
cd services/api-gateway
DONOR_SERVICE_URL=http://localhost:3001 PORT=8000 npm run dev
```

Services only publish ports in dev. In Docker, they are only reachable through the gateway.

## Try it

Demo accounts (dev only), all with the password `BloodLink2026!`:
`donneur@bloodlink.ma` (DONOR), `centre@bloodlink.ma` (CENTER_AGENT), `admin@bloodlink.ma` (ADMIN).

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
