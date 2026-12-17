# Project status

**Last updated: 17/12/2026** · Sprint S2 (14/12 → 25/12) · Full plan: [PLAN.md](PLAN.md) · Rules: [CONTRIBUTING.md](../CONTRIBUTING.md)

Update this file in your pull request when you finish something, or when you start something so nobody else takes it.

## Where we are

Scenario A (the main flow of the cahier des charges) works end to end on `main`, ahead of the S3 deadline:
a centre publishes an urgent O− request → only compatible, eligible donors within their radius are alerted (in app, live, web push, email) → a donor accepts → the centre confirms the donation → the stock goes up and the donor's recovery period starts.

Teammate Adano's v2 features (community requests, Moroccan rules, shortage forecast) were ported into the TypeScript services on 16/12. His JavaScript version is kept in git history (tag `adano-v2-js`).

## Done ✅

| Area | What works |
| --- | --- |
| Foundation | npm workspaces mono-repo, TypeScript, ESLint/Prettier, Jest, shared packages (`domain`, `events`, `common`), Docker Compose infra, Keycloak realm with 3 roles, Jenkinsfile |
| Gateway | Keycloak JWT check, routing, rate limit, Socket.IO tunnel to notifications |
| donor-service | Profile with consent (D-01), availability and alert radius (D-02), donation history (D-03), eligibility (B-01) |
| Moroccan rules | 60/90 days between donations (M/F), max 5/3 a year, age 18–65, ≥ 50 kg; overridable by env variables |
| inventory-service | Centres with admin validation, stock per blood type and thresholds (I-01…I-03), `stock.low`, national overview for the admin (I-04) |
| Shortage forecast | Days of stock left per type on the centre screen; under 7 days, eligible donors of that type nearby are invited (once a week) |
| request-service | Urgent requests (R-01, R-02), responses, arrival, confirmation, not eligible, auto-close and expiry (R-03), pre-filled request after `stock.low` (Scenario B) |
| Community requests | Anyone asks blood for a patient, given at a verified centre; anti-money rule (Law 03-94), max 3 open, reports and admin moderation |
| matching-service | PostGIS read model: compatible + eligible + within the donor's radius (G-01, G-02) |
| notification-service | MongoDB inbox, live updates (N-02), web push with VAPID (free, no Firebase), email via SMTP (N-01), FR/AR texts |
| Web app | Donor, centre agent and admin screens; notifications bell; community page; centres map; French and Arabic (right to left) |
| Web design | Design of the first web version ported to React: red theme, Plus Jakarta Sans / Instrument Sans, Material Symbols icons, sidebar per role, full landing page (FR/AR) |
| Login and sign-up pages | Keycloak theme `bloodlink` (infra/keycloak/themes): same design, tabs Se connecter / Créer un compte, FR/AR/EN, quick demo login (dev only, `BL_DEMO_LOGIN`) |
| Dev data | `npm run seed:dev`: verified centre CRTS Casablanca-Settat with stock and 28 days of history, its agent, a donor 2 km away |

## To do

Take an item by writing your name next to it in your pull request (or tell the team).

### Keycloak theme on an existing database

The realm import only runs on the first start. If your Keycloak was created before this theme, run once:

```
docker compose -f infra/docker-compose.yml up -d keycloak
docker exec bloodlink-keycloak-1 /opt/keycloak/bin/kcadm.sh config credentials --server http://localhost:8080 --realm master --user admin --password <KEYCLOAK_ADMIN_PASSWORD>
docker exec bloodlink-keycloak-1 /opt/keycloak/bin/kcadm.sh update realms/bloodlink -s loginTheme=bloodlink
```

### Placeholder screens (in the menu, marked "Bientôt", no service yet)

Each one shows what it will do (`apps/web/src/pages/ComingSoon.tsx`). Replace the placeholder route in `App.tsx` when the screen is built.

- [ ] Donor: appointments (`/donor/appointments`), pre-donation check (`/donor/precheck`), impact and badges (`/donor/impact`)
- [ ] Centre: donor check-in by code or QR (`/center/checkin`), appointments (`/center/appointments`)
- [ ] Admin: audit log (`/admin/audit`)

### Known gaps in what exists (small, good first tasks)

- [ ] Donor dashboard: warn when the profile has **no map location** (such a donor is never matched), and make the map point clearer in the form
- [ ] A donor who joins or becomes available **after** a request is published should still see open requests that match them
- [ ] Donor can say **"I can't come anymore"** after accepting (the API allows it, the screen hides it)
- [ ] **No-show:** reminder, then a "didn't come" status after a few hours
- [ ] Seed data: the starting stock counts as fresh donations, so only O− shows a forecast in the demo

### S3: 28/12 → 08/01

- [ ] OpenAPI per service + Swagger UI through the gateway
- [ ] Postman/Newman collection for the main scenarios
- [ ] Prisma migrations and SonarQube in CI (check the Jenkins pipeline end to end)
- [ ] OpenTelemetry tracing → Jaeger
- [ ] Redis cache for matching (only if needed: PostGIS is fast enough for now)

### S4: 11/01 → 22/01

- [ ] reward-service: nightly job publishing `donor.eligible.again` (B-02, Scenario C). notification-service already handles the event.
- [ ] Alert waves and donor ranking (G-03). The `wave` column exists but is not used yet.
- [ ] Prometheus + Grafana dashboards (each service already exposes `/metrics`)
- [ ] Deploy to a test server with HTTPS (web push needs it)
- [ ] P3 if time allows: badges (B-03), shareable request link (R-04), quiet hours (N-03)

### S5: 25/01 → 05/02

- [ ] Coverage ≥ 60 % on business logic, non-regression run
- [ ] Final deployment with demo data, 2–3 min video, report and slides
- [ ] Rehearse the "stop notification-service" demo (events wait in RabbitMQ, alerts go out on restart)

### Team and repo

- [ ] Protect `main` on GitHub (Settings → Branches): require a pull request and one approval
- [ ] Everyone sets `git config user.email` to their GitHub email (see CONTRIBUTING)
- [ ] Report in parallel: method comparison, UML (use cases, sequences for scenarios A/B/C, classes), architecture
