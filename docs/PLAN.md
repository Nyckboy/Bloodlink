# BloodLink: plan to tackle the project

_Written 9 Dec 2026, from `Cahier_des_charges_BloodLink_v2.pdf` and the current code in this folder._

---

## 1. Where we are today

### What the cahier des charges asks for
- **7 Node.js microservices in TypeScript and Express**: api-gateway, donor, inventory, request, matching, notification and reward. Each one has its own database ("database per service").
- **Infrastructure**: Keycloak (OAuth2/JWT, roles DONOR / CENTER_AGENT / ADMIN), RabbitMQ for events, PostgreSQL + PostGIS, MongoDB, Redis, Docker Compose.
- **Resilience**: timeout, axios-retry and an opossum circuit breaker on every REST call. Event consumers must be idempotent. Event names and payloads live in a shared `@bloodlink/events` package. Every API is described in OpenAPI.
- **Frontend**: React + TypeScript + Tailwind + Leaflet + Socket.IO. It must be responsive and available in French and Arabic.
- **Ops**: OpenTelemetry → Jaeger, Prometheus + Grafana, Jenkins, SonarQube, Jest with at least 60 % coverage on business logic, and an online deployment.
- **Schedule**: 6 sprints from 16/11/2026 to 05/02/2027. **We are now in S1, which ends 11/12.** By the planned schedule, S0 (Git, Docker Compose, Gateway, Keycloak, RabbitMQ) should already be finished.

### What the code is today
It's a **single Express app written in plain JavaScript, using SQLite, custom JWT + bcrypt auth, and a vanilla HTML/JS frontend** (`public/`). There's no Git repo, no Docker, no tests and no TypeScript.

| Worth keeping (reuse or port) | Must be replaced or fixed |
|---|---|
| ABO/Rh compatibility tables (`src/utils/eligibility.js`) | Monolith with one shared SQLite DB → split into microservices + Postgres |
| Eligibility rules: age 18–65, weight ≥ 50 kg, delay since last donation | Custom auth (bcrypt, hardcoded `JWT_SECRET`) → Keycloak |
| Stock status logic (Critical/Low/Healthy), thresholds, badge rules | **Distances are fake**: `2.8 + idx*1.4` and a hardcoded `3.2` → real PostGIS query |
| The flows UC1–UC6: stock in/out, request, accept/decline, confirm on site, ineligible on site, center approval | **No notifications are actually sent.** `notified_count` only counts compatible donors, with no radius or eligibility filter |
| Realistic Moroccan seed data (CRTS Rabat and Casablanca, stocks, donors) | `date_limite` is free text ("Today, 18:00"), so requests never close automatically when the deadline passes (R-03) |
| The UI screens (landing, donor, center and admin dashboards). Use them as mockups for React | Each request has one blood type; the CDC wants `requiredTypes[]`. Urgency values are `Critical`/`High` instead of `CRITICAL/HIGH/NORMAL` |
| Audit log idea | `center_id \|\| 1` fallback: an agent with no center silently acts on center 1 |
| | Fixed 56-day delay regardless of sex. The CDC says to validate it with the CNTS, so make it configurable per sex |
| | Stale README ("Simple Auth"), package name "lifeflow", unused `src/db.js` / `users.db` |

**Recommendation:** don't try to "split" the monolith piece by piece. Freeze it as a **reference prototype** by moving it to `legacy/`; it's also useful for the report and the mockups. Then build the target architecture alongside it, porting the business logic file by file. Most of the work is the platform foundation (the "socle"), not the logic, and you can't get the foundation by refactoring this code.

---

## 2. Target repository layout (mono-repo, npm workspaces)

```
bloodlink/
├─ packages/
│  ├─ events/          @bloodlink/events: event names, TS types, zod schemas, publish/consume helpers
│  ├─ common/          @bloodlink/common: logger (pino), correlation-id middleware, auth-header
│  │                   parsing, http client (axios + axios-retry + opossum), error handler,
│  │                   OTel bootstrap, Prometheus metrics middleware
│  └─ domain/          blood compatibility + eligibility rules (pure, 100 % tested)
├─ services/
│  ├─ api-gateway/     JWT check (Keycloak JWKS), routing, rate limit, WS proxy
│  ├─ donor-service/   Postgres+PostGIS: Donor, Donation
│  ├─ inventory-service/ Postgres: BloodCenter, BloodStock
│  ├─ request-service/ Postgres: UrgentRequest, RequestResponse
│  ├─ matching-service/ PostGIS read-model + Redis cache
│  ├─ notification-service/ MongoDB journal, FCM, SMTP, Socket.IO
│  └─ reward-service/  Postgres + node-cron: eligibility reminders, badges
├─ apps/web/           React + TS + Vite + Tailwind + Leaflet + i18next (fr/ar, RTL)
├─ infra/
│  ├─ docker-compose.yml (+ docker-compose.obs.yml for Jaeger/Prom/Grafana)
│  ├─ keycloak/realm-bloodlink.json   realm, clients, roles, demo users
│  ├─ rabbitmq/definitions.json        exchange, queues, DLQs
│  ├─ prometheus/ grafana/
│  └─ jenkins/Jenkinsfile, sonar-project.properties
├─ docs/               UML, architecture, OpenAPI specs, event catalog, ADRs
└─ legacy/             current prototype (read-only reference)
```

Every service follows the same template: `src/{app.ts, server.ts, routes/, controllers/, services/, events/, prisma/}`, `Dockerfile`, `openapi.yaml`, `jest.config.ts`. **Build the template once, then copy it.** This is the main way 3 people can deliver 7 services.

---

## 3. Key design decisions (settle these in week 1)

1. **Auth flow.** The web app uses Keycloak login (Authorization Code + PKCE, public client `bloodlink-web`). The gateway verifies the JWT against the Keycloak JWKS (`jose`), then forwards `x-user-id`, `x-user-roles` and `x-correlation-id`. The services trust these headers **only** inside the Docker network, because internal ports are not published. On first login, the frontend calls `POST /donors/me` to create the profile (registration = Keycloak self-registration + profile step).
2. **Events.** One topic exchange `bloodlink.events`. Each consumer gets its own durable queue plus a DLQ. The envelope is `{ eventId, type, occurredAt, correlationId, payload }`. Each consumer records processed `eventId`s in a `processed_events` table, which makes it idempotent.

   | Event | Producer | Consumers |
   |---|---|---|
   | `donor.updated` | donor | matching (read model) |
   | `donors.matched` | request | notification |
   | `request.response` | request | notification (WS to the center) |
   | `donation.confirmed` | request | donor (history, lastDonation), inventory (+units), reward (badges), matching |
   | `stock.low` | inventory | request (pre-filled draft) |
   | `request.closed` | request | notification |
   | `donor.eligible.again` | reward | notification |
3. **Matching without sharing a DB.** matching-service keeps a **read model** of donors (location point, blood type, availability, radius, birth date, weight, last donation), fed by `donor.updated` and `donation.confirmed`. The query is `ST_DWithin` + compatibility + eligibility, sorted by distance (then reliability, G-03). Redis caches results per request. This matches the CDC table, and it means matching keeps working when donor-service is down. *Fallback if time runs short:* matching calls a donor-service internal search endpoint over REST.
4. **Privacy (CNDP 09-08).** The center only ever sees **distance**, never coordinates. Collect explicit consent at signup. Only show a donor's phone number to the center after the donor accepts.
5. **Request lifecycle.** States are `OUVERTE → COUVERTE | EXPIREE | ANNULEE`, with `deadline` stored as a real timestamp. A cron job in request-service closes expired requests, and a request closes automatically once confirmed units ≥ needed units (R-03).
6. **Eligibility delay.** Make it configurable (e.g. men 8–12 weeks, women 12–16). Ask a CRTS for the real values and cite them in the report.

---

## 4. Revised sprint plan

S0 work is still missing, so the foundation has to be caught up now. The goal: **all P1 items work end to end by 08/01**, leaving S4–S5 for P2 items, deployment and polish.

### S1 rest: now → 11/12: **foundation ("socle")** (everyone, highest priority)
- [ ] `git init`, GitHub mono-repo, branch protection, PR template; move the prototype to `legacy/`
- [ ] npm workspaces, shared `tsconfig`, ESLint/Prettier
- [ ] `docker-compose.yml`: postgres+postgis (one DB per service), mongo, redis, rabbitmq (with management UI), keycloak (realm import), mailpit (dev SMTP)
- [ ] Keycloak realm: roles, `bloodlink-web` client, 3 demo users (reuse the prototype's demo emails)
- [ ] `@bloodlink/common` + `@bloodlink/events` + `@bloodlink/domain` (port `eligibility.js` to TS + Jest tests)
- [ ] api-gateway: JWKS verification, routes, rate limit, `/health`
- [ ] Service template + donor-service skeleton reachable through the gateway with a valid token
- [ ] Jenkinsfile v1: install → lint → test → build images
- **Demo at end of sprint:** log in via Keycloak → `GET /api/donors/me` through the gateway → see the queue in the RabbitMQ UI

### S2: 14/12 → 25/12: **donors, stocks, requests**
- Amine: donor-service (D-01, D-02, D-03), inventory-service (I-01, I-02, I-03 + `stock.low`), request-service CRUD (R-01, R-02)
- Mohamed: React app shell, Keycloak login, routing by role, i18n setup, donor profile screen with a Leaflet location picker, center stock screen (port the prototype's UI)
- Mouad: Prisma migrations in CI, OpenAPI per service + Swagger UI through the gateway, SonarQube, Postman/Newman collection
- **Demo:** a donor fills in their profile; an agent updates stock, drops below the threshold, and `stock.low` is visible in RabbitMQ

### S3: 28/12 → 08/01: **matching + notifications = Scenario A end to end** (MVP complete)
- Amine: matching-service (G-01, G-02, read model, Redis), `donors.matched` flow, request auto-close + expiry cron (R-03), consumers for `donation.confirmed`
- Mouad: notification-service (N-01 email via SMTP, push via FCM web push, Mongo journal), circuit breakers/retries checked, OpenTelemetry → Jaeger
- Mohamed: center dashboard (create request, live responses), donor alerts page (accept/decline), confirm/ineligible-on-site drawer
- **Demo:** Scenario A from the CDC: an O− request → the right donors get a push + email in under 30 s → a donor accepts → the agent confirms → stock goes up

### S4: 11/01 → 22/01: **P2: realtime, eligibility, reward, ops**
- reward-service: eligibility (B-01), nightly cron + `donor.eligible.again` (B-02, Scenario C)
- N-02 WebSocket live dashboard, I-04 admin stock dashboard, G-03 waves + ranking
- Scenario B: `stock.low` → pre-filled request the agent validates in one click
- Prometheus + Grafana dashboards; **deploy to a test server (VPS)**
- P3 only if ahead: badges (B-03), shareable link (R-04), quiet hours (N-03)

### S5: 25/01 → 05/02: **stabilisation and defence**
- Coverage ≥ 60 % on business logic, non-regression run with Newman, bug fixes
- Final deployment with credible demo data, a 2–3 min video, the report and the slides
- Rehearse the "kill notification-service" demo: the request is published, events wait in RabbitMQ, and the alerts go out on restart

The report runs in parallel from now on: context, method comparison (Scrum vs Cascade/Kanban, XP vs V/2TUP), UML (use cases, sequence diagrams for scenarios A/B/C, classes), and the architecture.

---

## 5. Definition of done (per user story)
Code reviewed in a PR by another member · Jest tests for the logic · OpenAPI updated · event added to the catalog if one is involved · works through the gateway in `docker compose up` · Jenkins green.

## 6. Risks to watch now
- **Schedule:** S0 is late. Protect P1, and drop P3 first (as the CDC itself says).
- **RAM:** Keycloak + RabbitMQ + 4 Postgres + Mongo + Redis + 7 services + Jaeger/Prometheus/Grafana + Jenkins/Sonar needs about 8–12 GB. Use one Postgres container with several databases, keep observability in a separate compose file, and run Jenkins/Sonar outside the dev laptops.
- **Web push** needs a Firebase project + VAPID key, and HTTPS on the deployed URL. Set this up by early S3.
- **Validate the need** with a CRTS or donor association early, so the report can quote real feedback.
