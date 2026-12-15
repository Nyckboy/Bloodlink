# 🩸 BloodLink — Blood donation network for Morocco

> **Microservices · web only · zero cost · medically safe.**
> BloodLink connects blood donors, transfusion centers and families of patients.
> Donors are alerted **only when their blood type is needed nearby**, centers manage their stock in
> real time, and **anyone** can ask for blood for a patient, always through a verified blood center.

EMSI PFA project (cahier des charges *BloodLink v2*). This branch is the **microservices version**:
an **API gateway** and **8 independent services** (auth, donor, inventory, request, matching,
notification, reward, audit), each with **its own database** and its own logic, talking through
**REST** and **RabbitMQ events** — see [section 5](#5-architecture). The web app (installable PWA) is
the same as in the single-server prototype on [`main`](https://github.com/Nyckboy/Bloodlink/tree/main).

---

## Table of contents

1. [The problem](#1-the-problem)
2. [What BloodLink does](#2-what-bloodlink-does)
3. [Who uses it (roles)](#3-who-uses-it-roles)
4. [Quick start](#4-quick-start)
5. [Architecture (microservices)](#5-architecture)
6. [Project structure](#6-project-structure)
7. [Data model](#7-data-model)
8. [Key workflows](#8-key-workflows)
9. [Medical rules (Morocco)](#9-medical-rules-morocco)
10. [Shortage forecast](#10-shortage-forecast)
11. [Notifications and web push](#11-notifications-and-web-push)
12. [Security and privacy](#12-security-and-privacy)
13. [API reference](#13-api-reference)
14. [Tests and CI](#14-tests-and-ci)
15. [Zero-cost stack and deployment](#15-zero-cost-stack-and-deployment)
16. [Configuration](#16-configuration)
17. [Roadmap](#17-roadmap)
18. [Team](#18-team)

---

## 1. The problem

When a patient needs blood in Morocco, families usually post a message in WhatsApp groups.
Most people who see it have an incompatible blood type, live too far away, or are not allowed to
donate yet. Centers, on their side, discover shortages (rare negative types, Ramadan, summer) when it is
already an emergency.

BloodLink fixes the three missing links:

| Missing link | BloodLink answer |
|---|---|
| The right donors are not reached | ABO/Rh matching + distance + eligibility: only donors who can really help are alerted |
| Families have no official channel | Community requests: anyone can ask, routed to a verified center |
| Shortages are seen too late | Stock forecast: eligible donors are invited **before** the stock runs out |

---

## 2. What BloodLink does

```mermaid
mindmap
  root((BloodLink))
    Donors
      Alerts for my blood type nearby
      Eligibility countdown
      Pre-donation check
      Book a slot
      Donor card with QR code
      Where did my blood go
      Share card and referrals
    Families
      Ask for blood for a patient
      Choose the center
      See who is coming
      Verified by center badge
    Blood centers
      Live stock by blood type
      Shortage forecast
      Urgent requests
      Check-in by donor code
      Confirm donations
      Verify community requests
    Admins
      Approve new centers
      Moderation queue
      Audit log export
      National overview
```

### Feature list

| Area | Features |
|---|---|
| **Matching** | ABO/Rh compatibility, Haversine distance vs. the donor's alert radius (5 / 10 / 20 km), city fallback, eligibility filter |
| **Community requests** | Anyone signed in can post; linked to a verified center; donors accept; requester marks "arrived"; center confirms; auto-close when covered; auto-expiry at the deadline |
| **Trust & safety** | "Verified by center" badge, money mentions refused (Law 03-94), phone shown only to accepted donors, 3 open requests max, reports, moderation queue |
| **Donor journey** | Eligibility by sex, 7-question pre-check (never a refusal), appointments with reminders, centers map, donor QR card, "where did my blood go?", badges |
| **Center tools** | Stock grid with ± adjustments, dispatch to a hospital, shortage forecast, urgent requests, check-in by code, appointment list, no-show |
| **Admin tools** | Center approval / rejection, moderation (restore / remove), audit log CSV export |
| **Social** | Strava-style share card (story or transparent sticker), privacy toggles off by default, referral link `/?ref=BL00001` |
| **Platform** | Installable PWA, offline app shell, free web push, in-app notifications bell |

---

## 3. Who uses it (roles)

```mermaid
flowchart LR
    D([👤 Donor])
    F([👪 Family / anyone signed in])
    C([🏥 Center agent])
    A([🛡️ Admin CNTS])

    subgraph BloodLink
      U1[Receive matching alerts]
      U2[Book a donation]
      U3[Ask for blood for a patient]
      U4[Answer a community request]
      U5[Manage stock and forecast]
      U6[Confirm a donation]
      U7[Verify a community request]
      U8[Approve centers]
      U9[Moderate reports]
      U10[Export audit log]
    end

    D --> U1 & U2 & U4
    F --> U3
    D --> U3
    C --> U3 & U5 & U6 & U7
    A --> U8 & U9 & U10 & U3
```

**Everyone is on the same level for community requests**: a donor, a center agent or an admin can all
ask for blood. Only the **medical** steps are restricted: a donation is confirmed only by the center.

| Role | Signs up as | Main screen |
|---|---|---|
| `DONOR` | Public sign-up (blood type, city, birth date, sex, weight, CNDP consent) | Donor dashboard |
| `CENTER_AGENT` | Public sign-up with a center name → **pending** until an admin approves the center | Stock & requests |
| `ADMIN` | Seeded (national CNTS account) | National admin portal |

---

## 4. Quick start

Requirements: **Node.js 20+** (tested on 20, 22 and 24) and **Docker** (for RabbitMQ, or for everything).

**Option A — everything in Docker (one command)**

```bash
git clone https://github.com/Nyckboy/Bloodlink.git
cd Bloodlink
git checkout feature/microservices
docker compose up --build -d     # http://localhost:3000 · RabbitMQ console http://localhost:15672
```

**Option B — services on your PC, only RabbitMQ in Docker** (best for development)

```bash
npm install                      # one install for the 9 services (npm workspaces)
npm run rabbitmq                 # starts RabbitMQ in Docker
npm start                        # 9 processes: gateway :3000 + services :3001-3008
```

On first start every service creates **its own** SQLite file in `services/<name>/data/` and fills it
with the same demo world (`npm run reset-data` to start again). `http://localhost:3000/api/health`
shows the state of every service.

```bash
npm test             # 44 tests: the whole platform booted in one process (no Docker needed)
npm run check        # syntax check of every JS file (services, shared toolkit, web app)
npm run dev          # restart a service automatically when its files change
```

### Demo accounts

Password for all accounts: **`BloodLink2026!`**

| Email | Role | Profile |
|---|---|---|
| `donneur@bloodlink.ma` | Donor | Youssef, O−, man, Rabat — donor code `BL00001` |
| `salma@bloodlink.ma` | Donor | Salma, O−, woman, Rabat |
| `omar@bloodlink.ma` | Donor | Omar, B−, posted a community request for his mother |
| `centre@bloodlink.ma` | Center agent | CRTS Rabat-Salé-Kénitra |
| `admin@bloodlink.ma` | Admin | National CNTS |

### 5-minute demo scenario

1. **Center** (`centre@`): the O− card says *"Empty in ~3 days"* → open the community section and click **Verify patient**.
2. **Donor** (`salma@`): the bell shows *"O− will run short in 3 days"*; the feed shows the **Verified by center** request → **Accept**; book a slot; answer the pre-check.
3. **Family** (`omar@`): *My requests* → donors → **This donor arrived at the center**.
4. **Center**: **Confirm donation** → stock +1, the request closes when covered; remove a bag with a hospital name → the donor gets *"Your blood is on its way"*.
5. **Donor**: generate the share card and the invite QR code.
6. **Admin** (`admin@`): moderation queue, approve a pending center, export the audit CSV.

---

## 5. Architecture

BloodLink runs as **9 independent Node.js processes**: one **API gateway** and **8 microservices**.
Each service has **its own logic, its own database file and its own deployment** (its own
`package.json`, its own Docker image). Services never read each other's database: they talk through
**REST** (when an answer is needed now) and **RabbitMQ events** (when nobody has to wait, or several
services react to the same fact).

Everything is **free and open source**: Node.js, Express, SQLite (one file per service), RabbitMQ,
Docker. Firebase is replaced by **standard Web Push (VAPID)**.

### 5.1 Overall view

```mermaid
flowchart TB
    subgraph Browser["🌐 Browser — installable PWA (unchanged web app)"]
        UI["index.html + js/app.js"]
        SW["service worker sw.js"]
    end

    GW["🚪 api-gateway :3000<br/>serves the PWA · helmet + CSP · rate limits<br/>JWT check · role guard · routing · /api/health"]

    subgraph Services["Microservices (private network, no public port)"]
        AU["auth-service :3001"]
        DO["donor-service :3002"]
        IN["inventory-service :3003"]
        RE["request-service :3004"]
        MA["matching-service :3005"]
        NO["notification-service :3006"]
        RW["reward-service :3007"]
        AD["audit-service :3008"]
    end

    MQ{{"🐇 RabbitMQ<br/>topic exchange bloodlink.events<br/>+ dead letters bloodlink.dlx"}}

    AUd[("auth.db")]
    DOd[("donor.db")]
    INd[("inventory.db")]
    REd[("request.db")]
    MAd[("matching.db")]
    NOd[("notification.db")]
    RWd[("reward.db")]
    ADd[("audit.db")]

    PS["Browser push services<br/>(free)"]

    UI -- "HTTPS + JWT" --> GW
    GW -- "REST + identity headers" --> AU & DO & IN & RE & NO & AD
    AU --- AUd
    DO --- DOd
    IN --- INd
    RE --- REd
    MA --- MAd
    NO --- NOd
    RW --- RWd
    AD --- ADd
    AU & DO & IN & RE <--> MQ
    MQ --> MA & NO & RW & AD
    NO -- "VAPID web push" --> PS --> SW
```

The web app did **not** change: the gateway exposes exactly the same `/api/...` paths as the former
monolith and routes each one to the service that owns it
([`services/api-gateway/src/config/routes.js`](services/api-gateway/src/config/routes.js)).

### 5.2 Services and responsibilities

| Service | Port | Owns (its database) | Main responsibilities | Publishes | Consumes |
|---|---|---|---|---|---|
| **api-gateway** | 3000 | — (no database) | Serves the PWA, security headers, rate limits, verifies the JWT once, role guard, routes, aggregated health | — | — |
| **auth-service** | 3001 | `users` (accounts, password hashes, reset codes, referral codes) | Register (saga), login, JWT, `/me` (composed), profile, password change/reset | `user.registered` | `center.approved`, `center.rejected` |
| **donor-service** | 3002 | `donors`, `donations`, `appointments` | Medical profile, **Moroccan eligibility** (60/90 days, 5/3 per year), donation history, appointments, pre-check, share prefs, QR check-in, walk-in donation, blood journey (F-01) | `donor.updated`, `donation.confirmed`, `donation.dispatched`, `appointment.booked`, `appointment.reminder`, `donor.eligible.again` | — |
| **inventory-service** | 3003 | `blood_centers`, `blood_stocks`, `stock_movements` | Centers and national approval (UC6), stock in/out (UC2), **shortage forecast**, landing-page live data | `center.registered`, `center.approved`, `center.rejected`, `stock.updated`, `stock.low` | `donation.confirmed` (+1 bag) |
| **request-service** | 3004 | `urgent_requests`, `request_responses`, `community_requests`, `community_responses`, `community_reports` | Center urgent requests (UC3–UC5), **community requests (everyone at the same level)**, answers, "arrived", center confirmation (M-03), verified badge, reports, moderation | `donors.matched`, `request.response`, `request.closed`, `request.verified`, `request.suspended`, `request.removed`, `community.donated` | — |
| **matching-service** | 3005 | `donor_projection` (read model) | Compatible ABO/Rh + available + eligible + within radius, sorted by distance; donor counts | — | `donor.updated` |
| **notification-service** | 3006 | `notifications`, `push_subscriptions`, `app_settings` (VAPID) | Turns every fact into in-app notifications + free web push; idempotent (dedupe keys) | — | 14 event types (see 5.4) |
| **reward-service** | 3007 | `donor_rewards`, `referrals` | Badges (First Drop, Rapid Responder, Rare Type Hero, 5× Lifesaver, Ambassador), referral counters | — | `donor.updated`, `user.registered`, `request.response` |
| **audit-service** | 3008 | `audit_logs` | National audit trail (Law 09-08 / CNDP), CSV export, national admin dashboard | — | `audit.logged` (from every service) |

**Shared toolkit** [`shared/`](shared/src) (`@bloodlink/shared`) — plumbing only, **no business data**:
service factory (same health check, JSON errors and identity handling everywhere), RabbitMQ event
bus with **transactional outbox**, **idempotent consumers** and dead letters, resilient REST client
(**timeout, retry, circuit breaker**), SQLite helper, and the national reference rules (ABO/Rh tables,
Moroccan eligibility, distance).

### 5.3 How services talk to each other

**REST (synchronous)** — only when the caller needs the answer to reply to the user:

| Caller → callee | Call | Why | If the callee is down |
|---|---|---|---|
| gateway → every service | public `/api/...` paths | the user waits | 503 JSON "service temporarily unavailable" |
| auth → inventory | `POST /internal/centers` | registration of an agent creates its PENDING center | registration refused (503), nothing created |
| auth → donor | `POST /internal/profiles` | registration of a donor creates the medical profile | **compensation**: the account is deleted, 503 |
| auth → donor / inventory | `GET /internal/profiles/:id`, `/internal/centers/:id/stocks` | `/api/auth/me` and login show the full profile | sign-in still works, profile part missing |
| request → matching | `POST /internal/match` | the donors to alert are needed now | request saved, 0 donors alerted |
| request → donor | `GET /internal/profiles/:id`, `POST /internal/donations` | eligibility before accepting; record the donation on confirmation | action refused with a clear message |
| request → inventory | `GET /internal/centers/:id` | a community request must name a VERIFIED center (M-02) | action refused |
| donor → request / reward | `POST /internal/alerts`, `GET /internal/rewards/:id` | donor dashboard | dashboard loads, `degraded: ["alerts"]` or `["badges"]` |
| inventory → request / donor / matching | workspace, dispatch, stats | center dashboard, landing page, blood journey | dashboard loads with the missing part empty |
| audit → inventory / donor / request | `/internal/national`, `/internal/stats` | national dashboard | dashboard loads, `degraded: [...]` |
| notification → auth / matching | `/internal/users`, `/internal/match` | find admins / agents; shortage invitations | the event is retried, then dead-lettered |

**Events (asynchronous)** — when nobody has to wait, or several services react to one fact:

```mermaid
flowchart LR
    subgraph producer["Producer service"]
        BIZ["business action"] -- "same database" --> OB[("outbox table")]
        OB --> RL["relay<br/>every 2 s + on publish"]
    end
    RL -- "persistent message<br/>confirm channel" --> X{{"topic exchange<br/>bloodlink.events<br/>routing key = event type"}}
    X --> Q1["queue notification-service.events"]
    X --> Q2["queue inventory-service.events"]
    X --> Q3["queue … one per consumer"]
    Q1 --> C1["consumer<br/>skip if eventId in processed_events"]
    C1 -- "fails twice" --> DLX{{"bloodlink.dlx"}} --> DLQ["notification-service.dlq"]
```

### 5.4 Event catalog

Envelope of every event ([`shared/src/events.js`](shared/src/events.js)):

```json
{
  "eventId": "uuid — idempotency key",
  "type": "donation.confirmed",
  "occurredAt": "2026-12-15T10:00:00.000Z",
  "source": "donor-service",
  "correlationId": "same id as the HTTP request that caused it",
  "payload": { "donationId": 12, "donorId": 1, "centerId": 1, "groupe_sanguin": "O-" }
}
```

| Event | Producer | Consumers | Effect |
|---|---|---|---|
| `user.registered` | auth | notification, reward | referral notification, referral counter |
| `center.approved` / `center.rejected` | inventory | auth | agent's "verified" flag in the session |
| `donor.updated` | donor | matching, reward | donor read model, badge facts |
| `donors.matched` | request | notification | alerts to the matched donors (urgent or community) |
| `request.response` | request | notification, reward | "X is coming to donate", Rapid Responder badge |
| `request.closed` | request | notification | "no need to go" to donors who accepted |
| `request.verified` | request | notification | "your request was verified by the center" |
| `request.suspended` / `request.removed` | request | notification | admins alerted / author told |
| `community.donated` | request | notification | "X donated for your patient" |
| `donation.confirmed` | donor | inventory, notification | **stock +1**, "thank you" |
| `donation.dispatched` | donor | notification | "your blood is on its way to a patient" |
| `appointment.booked` / `appointment.reminder` | donor | notification | booking confirmation, reminder the day before |
| `donor.eligible.again` | donor | notification | "you can donate again" |
| `stock.low` | inventory | notification (→ matching) | invite eligible donors of the **exact** type + warn the agents |
| `stock.updated` | inventory | — (available for dashboards) | — |
| `audit.logged` | every service | audit | national audit trail |

### 5.5 Scenario A — community request, from "I need blood" to "stock +1"

```mermaid
sequenceDiagram
    autonumber
    actor FA as Family (any user)
    participant GW as api-gateway
    participant RS as request-service
    participant IS as inventory-service
    participant MS as matching-service
    participant DS as donor-service
    participant MQ as RabbitMQ
    participant NS as notification-service
    actor DN as Donor
    actor AG as Center agent

    FA->>GW: POST /api/community (patient, O−, center 1)
    GW->>GW: verify JWT, add identity headers
    GW->>RS: forward
    RS->>IS: GET /internal/centers/1 (must be VERIFIED)
    RS->>MS: POST /internal/match (O−, near the center)
    MS-->>RS: donor ids sorted by distance
    RS->>RS: save request + outbox(donors.matched)
    RS-->>FA: 201 (does not wait for notifications)
    RS->>MQ: donors.matched
    MQ->>NS: donors.matched
    NS-->>DN: in-app + web push
    DN->>GW: POST /api/community/:id/respond
    GW->>RS: forward
    RS->>DS: GET /internal/profiles/:id (eligibility)
    RS->>MQ: request.response
    MQ->>NS: "Youssef is coming"
    AG->>GW: POST /center/community-responses/:id/confirm
    GW->>RS: forward
    RS->>DS: POST /internal/donations (rules checked again)
    DS->>MQ: donation.confirmed + donor.updated
    par one fact, several consumers
        MQ->>IS: stock +1 (O−)
        MQ->>NS: "thank you" to the donor
        MQ->>MS: read model: donor in recovery
    end
    RS->>MQ: community.donated
    MQ->>NS: "Youssef donated for your patient"
```

### 5.6 Scenario B — registration saga with compensation

```mermaid
sequenceDiagram
    autonumber
    actor U as New donor
    participant GW as api-gateway
    participant AU as auth-service
    participant DS as donor-service
    participant MQ as RabbitMQ

    U->>GW: POST /api/auth/register
    GW->>AU: forward (public route)
    AU->>AU: validate, hash password, INSERT account
    AU->>DS: POST /internal/profiles (blood type, sex, birth date, weight…)
    alt donor-service answers
        DS-->>AU: 201 profile
        DS->>MQ: donor.updated → matching + reward
        AU->>MQ: user.registered → referral notification + counter
        AU-->>U: 201 + JWT + composed profile (eligibility)
    else donor-service down
        AU->>AU: compensation: DELETE account
        AU-->>U: 503 "Registration is temporarily unavailable"
    end
```

### 5.7 Scenario C — background reactions

```mermaid
sequenceDiagram
    autonumber
    participant IS as inventory-service
    participant DS as donor-service
    participant MQ as RabbitMQ
    participant NS as notification-service
    participant MS as matching-service
    participant AU as auth-service
    actor DN as Donors
    actor AG as Center agents

    Note over IS: every 6 h — forecast: O− empty in 3 days
    IS->>MQ: stock.low (once per center, type and week)
    MQ->>NS: stock.low
    NS->>MS: POST /internal/match (O−, exact type)
    NS-->>DN: "O− will run short in 3 days, book a slot"
    NS->>AU: GET /internal/users?role=CENTER_AGENT&center_id=1
    NS-->>AG: "Forecast: O− empty around …"

    Note over DS: every 6 h — recovery periods and appointments
    DS->>MQ: donor.eligible.again / appointment.reminder (once each)
    MQ->>NS: deliver
    NS-->>DN: "You can donate again" / "Reminder: tomorrow at 10:00"
```

### 5.8 Data ownership (database per service)

Between services a relation is a **plain id**, never a foreign key. When a service needs another
service's data to display it later, it stores a **snapshot** taken at write time (for example the
center name on a donation, the donor name on an answer), so reads never depend on another service.

```mermaid
flowchart LR
    subgraph auth_db["auth.db — auth-service"]
        A1["users<br/>id · email · password hash · role · center_id · referral_code · referred_by"]
    end
    subgraph donor_db["donor.db — donor-service"]
        D1["donors<br/>user_id · blood type · sex · birth date · weight · city · GPS · radius · last donation · pre-check · share prefs"]
        D2["donations<br/>donor_id · center_id + center name snapshot · request ids · dispatched_to"]
        D3["appointments<br/>donor_id · center_id + snapshot · slot · status"]
    end
    subgraph inventory_db["inventory.db — inventory-service"]
        I1["blood_centers · blood_stocks · stock_movements"]
    end
    subgraph request_db["request.db — request-service"]
        R1["urgent_requests + center snapshot"]
        R2["request_responses + donor snapshot"]
        R3["community_requests · community_responses · community_reports"]
    end
    subgraph matching_db["matching.db — matching-service"]
        M1["donor_projection (read model)"]
    end
    subgraph notif_db["notification.db"]
        N1["notifications · push_subscriptions · app_settings"]
    end
    subgraph reward_db["reward.db"]
        W1["donor_rewards · referrals"]
    end
    subgraph audit_db["audit.db"]
        L1["audit_logs"]
    end
    D1 -. "user_id = users.id" .-> A1
    D2 -. "center_id" .-> I1
    R2 -. "donor_id" .-> D1
    M1 -. "rebuilt from donor.updated" .-> D1
```

Every service database also has two technical tables: `outbox` (events waiting to be sent) and
`processed_events` (events already handled, for idempotency).

### 5.9 API composition (dashboards)

A dashboard needs data owned by several services. The **owning service of the page** composes it with
REST calls in parallel, and marks missing parts instead of failing:

| Page | Composed by | From |
|---|---|---|
| `GET /api/auth/me`, login | auth-service | account + donor-service profile & eligibility (+ inventory stocks for agents) |
| `GET /api/platform/donor/overview` | donor-service | own history/appointments + request-service alerts + reward-service badges & referrals |
| `GET /api/platform/center/overview` | inventory-service | own stocks & forecast + request-service requests + donor-service donations & appointments |
| `GET /api/platform/admin/overview` | audit-service | own audit trail + inventory national stocks + donor & request KPIs |
| `GET /api/platform/public/overview` | inventory-service | own stocks + matching-service donor counts + request-service open requests |

The answer carries `degraded: []`, or the list of missing parts (`["badges"]`…) when a dependency is down.

### 5.10 Security across the services

```mermaid
sequenceDiagram
    autonumber
    participant APP as Web app
    participant GW as api-gateway
    participant SV as Service
    participant SV2 as Other service

    APP->>GW: /api/... + Authorization: Bearer JWT (or httpOnly cookie)
    GW->>GW: helmet + CSP · rate limit · verify JWT · role guard
    GW->>GW: drop any x-user-* / x-internal-token header sent by the browser
    GW->>SV: forward + x-internal-token + x-user-id / role / name / center + x-correlation-id
    SV->>SV: trust identity ONLY if x-internal-token is valid (timing-safe compare)
    SV->>SV: check role again + ownership (author, center of the request)
    SV->>SV2: /internal/... with the internal token
    Note over SV,SV2: /internal routes are refused without the token<br/>and are not routed by the gateway
```

- Only the gateway is published (port 3000). Services listen on the private Docker network.
- JWT secret shared by gateway and auth-service only; `INTERNAL_TOKEN` shared by services.
- Health data (Law 09-08): the donor's exact position stays in donor/matching services; centers see a
  rounded distance; the family's phone is shown only to donors who accepted.
- Rate limits: 20 sign-in attempts / 15 min, 30 posts or reports / hour, 300 API calls / min.

### 5.11 Resilience

| Mechanism | Where | Effect |
|---|---|---|
| Timeout (3 s) on every REST call | `shared/src/http.js` | A slow service cannot block a request |
| Retries with backoff (GET only) | `shared/src/http.js` | Short network glitches are absorbed, no double writes |
| Circuit breaker (5 failures → open 15 s, then half-open) | `shared/src/http.js` | A dead service fails fast |
| Fallbacks + `degraded` flag | composed dashboards | Pages load even with a service down |
| Saga compensation | auth-service register | No half-created account |
| Transactional outbox + relay | `shared/src/events.js` | RabbitMQ down = events wait in the service's database, nothing lost |
| Durable queues, persistent messages, confirm channel | RabbitMQ | A stopped consumer gets its events when it restarts |
| Idempotent consumers (`processed_events`) + dedupe keys | every consumer | An event received twice changes nothing twice |
| Retry once, then dead-letter queue | `<service>.dlq` via `bloodlink.dlx` | Poison messages are isolated, not lost |
| Automatic reconnection | event bus | Services survive a RabbitMQ restart |
| Read model rebuild | matching, reward | Deleting `matching.db` is harmless: it rebuilds from donor-service |

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> Open: 5 failures in a row
    Open --> HalfOpen: after 15 s
    HalfOpen --> Closed: test call succeeds
    HalfOpen --> Open: test call fails
    note right of Open: calls fail fast, the caller uses its fallback
```

### 5.12 Deployment

```mermaid
flowchart TB
    subgraph host["docker compose — network bloodlink (DNS by service name)"]
        GW["api-gateway :3000 (published)"]
        subgraph svc["Services (no published port)"]
            AU[auth-service] & DO[donor-service] & IN[inventory-service] & RE[request-service]
            MA[matching-service] & NO[notification-service] & RW[reward-service] & AD[audit-service]
        end
        MQ{{"rabbitmq:3.13-management<br/>:5672 · console :15672"}}
        VOL[("one Docker volume per service<br/>auth-data · donor-data · …")]
    end
    GW --> svc
    svc <--> MQ
    svc --- VOL
```

- **One image recipe for all services** ([`Dockerfile`](Dockerfile), `--build-arg SERVICE=…`): each
  image contains only its service and the shared toolkit.
- **Without Docker for the services**: `npm start` runs the 9 processes on the PC
  ([`scripts/start-all.js`](scripts/start-all.js)); only RabbitMQ needs Docker (`npm run rabbitmq`).
- The RabbitMQ console (http://localhost:15672, `bloodlink` / `bloodlink`) shows the exchange, one
  queue per consumer and the dead-letter queues — useful for the jury demo.
- `GET /api/health` on the gateway shows every service (up/down, response time, connected to RabbitMQ,
  events waiting in its outbox).
- A correlation id follows a request across the gateway, the services and the events.

### 5.13 Inside one service

Every service keeps the structure of the first version of the project (`config`, `routes`,
`controllers`, `services`), built with the same factory:

```mermaid
flowchart LR
    REQ["HTTP request<br/>from gateway or a service"] --> ID["identity<br/>(internal token → req.user)"]
    ID --> RT["routes<br/>requireAuth / requireRole / requireInternal"]
    RT --> CT["controllers<br/>validation + business rules"]
    CT --> DB[("own SQLite file")]
    CT --> OUT["ctx.publish(event)<br/>→ outbox"]
    CT --> CL["clients.x.get/post<br/>(timeout · retry · breaker)"]
    MQ{{RabbitMQ}} --> EH["event handlers<br/>(idempotent)"] --> DB
    JB["jobs (every 6 h)"] --> OUT
```

### 5.14 Relation to the specification and the team branch

The cahier des charges names heavier tools for production. This implementation keeps the same
architecture with free, light equivalents, so each can be swapped later without changing the design:

| Cahier des charges | This implementation | Swap later |
|---|---|---|
| Keycloak (OpenID Connect) | auth-service (bcrypt + JWT) behind the gateway | Replace auth-service by Keycloak; the gateway keeps verifying JWTs |
| PostgreSQL + PostGIS, MongoDB | one SQLite file per service | Change the `db.js` of one service at a time |
| Redis cache for matching | matching-service read model | Add Redis in front of `/internal/match` |
| Firebase | Web Push (VAPID) — free | — |
| axios-retry + opossum | `shared/src/http.js` (same patterns, no dependency) | — |
| Jaeger / Prometheus / Grafana | correlation id + `/api/health` | Add OpenTelemetry to the service factory |
| Jenkins + SonarQube | GitHub Actions (free) | `infra/jenkins` on the team branch |

The teammates' TypeScript implementation lives on
[`feat/sprint1-socle`](https://github.com/Nyckboy/Bloodlink/tree/feat/sprint1-socle); the
single-server prototype stays on [`main`](https://github.com/Nyckboy/Bloodlink/tree/main).

---

## 6. Project structure

```
Bloodlink/
├── services/
│   ├── api-gateway/
│   │   ├── public/                    the web app (PWA): index.html, js/app.js, sw.js, icons…
│   │   └── src/
│   │       ├── server.js              security, JWT check, role guard, proxy, /api/health
│   │       ├── config/routes.js       path prefix → owning service, public routes, role guards
│   │       ├── config/security.js     helmet + CSP, rate limiters
│   │       └── services/proxy.js      streaming proxy, identity headers, 503/504 JSON
│   ├── auth-service/src/              config/db.js · routes · controllers/authController.js · services/tokens.js
│   ├── donor-service/src/             config/db.js · controllers (donor, center, internal) · services (profiles, donations, jobs)
│   ├── inventory-service/src/         config/db.js · controllers (inventory, internal) · services (forecast, eventHandlers)
│   ├── request-service/src/           config/db.js · controllers (community, center, internal) · services (directory, requests)
│   ├── matching-service/src/          config/db.js · services (projection, matching) · routes/internalRoutes.js
│   ├── notification-service/src/      config/db.js · services (notify, push, eventHandlers) · controllers · routes
│   ├── reward-service/src/            config/db.js · services/rewards.js · routes/internalRoutes.js
│   └── audit-service/src/             config/db.js · controllers/adminController.js · routes
│       (each service: package.json + src/server.js; its database goes to services/<name>/data/)
├── shared/src/                        @bloodlink/shared
│   ├── service.js                     service factory (health, JSON errors, start/stop, jobs)
│   ├── events.js                      RabbitMQ event bus: outbox, relay, idempotent consumers, DLQ, memory driver
│   ├── http.js · clients.js           resilient REST client (timeout, retry, circuit breaker), one per service
│   ├── identity.js                    identity headers, requireAuth / requireRole / requireInternal
│   ├── db.js · config.js              SQLite helper, ports / URLs / secrets
│   └── rules/                         medicalRules.js · eligibility.js · geo.js (national reference rules)
├── tests/                             Jest: whole platform in one process (platform.test.js), event bus, rules
├── scripts/                           start-all.js · reset-data.js · check-syntax.js
├── Dockerfile · docker-compose.yml · .dockerignore
├── .github/workflows/ci.yml           tests on Node 20/22 + Docker image build
├── .env.example                       configuration template
├── PLANNING.md · PLAN.md              planning documents
└── Cahier_des_charges_BloodLink_v2.pdf
```

---

## 7. Data model

The diagram below is the **logical** model of the whole platform. Physically, the tables are split
between the services (see [5.8](#58-data-ownership-database-per-service)): `users` → auth-service
(credentials) and donor-service (medical profile, as `donors`); `donations`, `appointments` →
donor-service; `blood_centers`, `blood_stocks`, `stock_movements` → inventory-service; requests,
answers and reports → request-service; `notifications`, `push_subscriptions` → notification-service;
`audit_logs` → audit-service. A link between two services is a plain id, never a foreign key.

```mermaid
erDiagram
    USERS ||--o{ DONATIONS : gives
    USERS ||--o{ REQUEST_RESPONSES : answers
    USERS ||--o{ COMMUNITY_REQUESTS : posts
    USERS ||--o{ COMMUNITY_RESPONSES : answers
    USERS ||--o{ COMMUNITY_REPORTS : files
    USERS ||--o{ APPOINTMENTS : books
    USERS ||--o{ NOTIFICATIONS : receives
    USERS ||--o{ PUSH_SUBSCRIPTIONS : owns
    USERS }o--o| BLOOD_CENTERS : "agent works at"
    USERS }o--o| USERS : "referred by"

    BLOOD_CENTERS ||--o{ BLOOD_STOCKS : holds
    BLOOD_CENTERS ||--o{ STOCK_MOVEMENTS : logs
    BLOOD_CENTERS ||--o{ URGENT_REQUESTS : publishes
    BLOOD_CENTERS ||--o{ COMMUNITY_REQUESTS : "collects for"
    BLOOD_CENTERS ||--o{ DONATIONS : records
    BLOOD_CENTERS ||--o{ APPOINTMENTS : hosts

    URGENT_REQUESTS ||--o{ REQUEST_RESPONSES : gets
    COMMUNITY_REQUESTS ||--o{ COMMUNITY_RESPONSES : gets
    COMMUNITY_REQUESTS ||--o{ COMMUNITY_REPORTS : gets
    COMMUNITY_REQUESTS ||--o{ DONATIONS : "covered by"

    USERS {
        int id PK
        text nom
        text email UK
        text role "DONOR CENTER_AGENT ADMIN"
        text groupe_sanguin
        text sexe "M F"
        text date_naissance
        real poids
        text ville
        real latitude
        real longitude
        int rayon_alerte_km
        int disponible
        text dernier_don
        int center_id FK
        text referral_code "BL00001"
        int referred_by FK
        text precheck_result "GO CHECK"
        text share_prefs "JSON"
    }
    BLOOD_CENTERS {
        int id PK
        text name
        text ville
        text address
        real latitude
        real longitude
        text status "PENDING VERIFIED REJECTED"
        text phone
        text opening_hours
    }
    BLOOD_STOCKS {
        int id PK
        int center_id FK
        text groupe_sanguin
        int unites
        int seuil_min
        int target_7d
    }
    STOCK_MOVEMENTS {
        int id PK
        int center_id FK
        text groupe_sanguin
        int delta
        text reason "IN OUT DONATION"
        datetime created_at
    }
    URGENT_REQUESTS {
        int id PK
        int center_id FK
        text groupe_sanguin
        int unites_demandees
        text urgence
        text date_limite
        text statut "OUVERTE COUVERTE"
    }
    REQUEST_RESPONSES {
        int id PK
        int request_id FK
        int donor_id FK
        text statut "ACCEPTED DECLINED CONFIRMED INELIGIBLE"
        real distance_km
    }
    COMMUNITY_REQUESTS {
        int id PK
        int requester_id FK
        int center_id FK
        text patient_name
        text relation
        text groupe_sanguin
        int unites_demandees
        text urgence
        text hospital_name
        text contact_phone
        text date_limite
        text statut "OUVERTE COUVERTE ANNULEE EXPIREE SUSPENDUE"
        int report_count
        datetime verified_at
        text verified_by
    }
    COMMUNITY_RESPONSES {
        int id PK
        int request_id FK
        int donor_id FK
        text statut "ACCEPTED DECLINED ARRIVED DONATED INELIGIBLE"
    }
    COMMUNITY_REPORTS {
        int id PK
        int request_id FK
        int reporter_id FK
        text reason "FAKE MONEY DUPLICATE OTHER"
    }
    DONATIONS {
        int id PK
        int donor_id FK
        int center_id FK
        int request_id FK
        int community_request_id FK
        text date_don
        int volume_ml
        text groupe_sanguin
        text dispatched_to
        text dispatched_at
    }
    APPOINTMENTS {
        int id PK
        int donor_id FK
        int center_id FK
        text slot_date
        text slot_time
        text statut "BOOKED CANCELLED DONE NO_SHOW"
    }
    NOTIFICATIONS {
        int id PK
        int user_id FK
        text type
        text title
        text body
        text dedupe_key UK
        datetime read_at
    }
    PUSH_SUBSCRIPTIONS {
        int id PK
        int user_id FK
        text endpoint UK
        text p256dh
        text auth
    }
```

Two more tables are not shown: `audit_logs` (who did what, when — exported as CSV by the admin) and
`app_settings` (key/value, stores the generated VAPID keys).

---

## 8. Key workflows

### 8.1 Community request — from "I need blood" to "donation confirmed"

```mermaid
sequenceDiagram
    autonumber
    actor F as Family (any user)
    participant BL as BloodLink
    actor D as Compatible donor
    actor C as Center agent

    F->>BL: Post request (patient, type, units, hospital, CENTER, deadline, phone)
    BL->>BL: Checks: verified center · future deadline · phone · no money · max 3 open
    BL->>BL: Match compatible + nearby + eligible donors
    BL-->>D: 🔔 Community alert (in-app + push)
    C->>BL: Verify patient (optional, adds "Verified by center")
    BL-->>F: 🔔 Your request was verified
    D->>BL: Accept
    BL->>BL: Re-check compatibility + eligibility
    BL-->>D: Center address, hours, family phone
    BL-->>F: 🔔 A donor is coming
    D->>C: Goes to the CENTER (never to the bedside)
    F->>BL: "This donor arrived" (signal only)
    C->>BL: Medical interview → Confirm donation
    BL->>BL: Donation recorded · stock +1 · donor's last donation = today
    BL-->>D: 🔔 Donation confirmed, thank you
    alt units reached
        BL->>BL: Request closed as COUVERTE
        BL-->>F: 🔔 Your request is covered
    end
```

### 8.2 Community request statuses

```mermaid
stateDiagram-v2
    [*] --> OUVERTE: posted
    OUVERTE --> COUVERTE: center confirmed enough donations<br/>or author marks covered
    OUVERTE --> ANNULEE: author cancels
    OUVERTE --> EXPIREE: deadline passed
    OUVERTE --> SUSPENDUE: 1 MONEY report<br/>or 3 reports
    SUSPENDUE --> OUVERTE: admin RESTORE
    SUSPENDUE --> ANNULEE: admin REMOVE
    COUVERTE --> [*]
    ANNULEE --> [*]
    EXPIREE --> [*]
```

### 8.3 A donor's answer to a community request

```mermaid
stateDiagram-v2
    [*] --> ACCEPTED: donor accepts
    [*] --> DECLINED: donor declines
    ACCEPTED --> ARRIVED: requester "donor arrived"
    ACCEPTED --> DONATED: center confirms
    ARRIVED --> DONATED: center confirms
    ACCEPTED --> INELIGIBLE: center "not eligible on site"
    ARRIVED --> INELIGIBLE: center "not eligible on site"
    DONATED --> [*]
    INELIGIBLE --> [*]
    DECLINED --> [*]
```

### 8.4 Center urgent request (official channel)

```mermaid
sequenceDiagram
    autonumber
    actor C as Center agent
    participant BL as BloodLink
    actor D as Donors
    C->>BL: Stock card is Low/Critical → "Create pre-filled urgent request"
    BL->>BL: findMatchingDonors(center location, type)
    BL-->>D: 🔔 Center alert
    D->>BL: Accept (eligibility re-checked)
    D->>C: Comes to the center
    C->>BL: Confirm (or "not eligible on site")
    BL->>BL: Donation + stock +1 · request COUVERTE when units reached
```

### 8.5 Appointment, pre-check and check-in

```mermaid
flowchart TD
    A[Donor opens Book a donation] --> B{Recovery period over?}
    B -- No --> B1[Slots open from the next eligible date]
    B -- Yes --> C[Choose center on map or list + date]
    C --> D[Hourly slots from opening hours<br/>4 places per slot]
    D --> E[Book · 1 active booking per donor]
    E --> F[🔔 Reminder the day before]
    F --> G[Pre-check: 7 questions]
    G --> H{Any yes?}
    H -- No --> H1[GO: ready to come]
    H -- Yes --> H2[CHECK: call the center first<br/>never a refusal]
    H1 & H2 --> I[At the center: agent types donor code BL000xx<br/>or scans the QR card]
    I --> J[Agent sees eligibility + pre-check + appointment]
    J --> K{Physician decision}
    K -- Fit --> L[Confirm donation → stock +1, appointment DONE]
    K -- Not fit --> M[No donation recorded]
    E -. donor does not come .-> N[Agent marks NO_SHOW]
```

### 8.6 "Where did my blood go?"

```mermaid
sequenceDiagram
    actor C as Center agent
    participant BL as BloodLink
    actor D as Donor
    C->>BL: Stock − 1 for O−, sent to "CHU Ibn Sina — Rabat"
    BL->>BL: Pick the oldest undispatched O− donation (FIFO)
    BL->>BL: donations.dispatched_to / dispatched_at
    BL-->>D: 🔔 Your blood is on its way to CHU Ibn Sina ❤
    Note over D: Shown in "My blood's journey".<br/>Never the patient's identity.
```

### 8.7 Share card and referrals

```mermaid
flowchart LR
    A[Confirmed donations] --> B[Stats: donations · litres · lives helped · on-time streak · badges]
    B --> C[Canvas 1080×1920]
    P[Privacy toggles<br/>name · type · city · center<br/>all OFF by default] --> C
    R[Referral code BL000xx] --> Q[QR code /?ref=CODE] --> C
    C --> S1[Story image]
    C --> S2[Transparent sticker]
    S1 & S2 --> W[Web Share API<br/>or download PNG]
    W --> F[Friend opens link → sign-up form pre-opened]
    F --> K[Referrer sees: invited · already donated]
```

The card values **regularity** ("on time at each eligibility date"), never the number of donations,
so it never pushes anyone to donate more often than the medical rules allow.

---

## 9. Medical rules (Morocco)

Rules live in [`shared/src/rules/medicalRules.js`](shared/src/rules/medicalRules.js) (used by donor-service and matching-service) and can be changed with
environment variables once validated with the CNTS.

| Rule | Men | Women | Source |
|---|---|---|---|
| Minimum interval between whole-blood donations | **60 days** | **90 days** | CNTS / CRTS practice |
| Maximum donations per rolling 12 months | **5** | **3** | CNTS / CRTS practice |
| Age | 18 – 65 | 18 – 65 | |
| Weight | ≥ 50 kg | ≥ 50 kg | |
| Sex unknown | the most protective rule (90 days) | | |

```mermaid
flowchart TD
    S[Donor profile] --> A{Age 18–65?}
    A -- No --> X[Not eligible + reason]
    A -- Yes --> W{Weight ≥ 50 kg?}
    W -- No --> X
    W -- Yes --> I{"Days since last donation ≥ interval?<br/>60 (M) / 90 (F)"}
    I -- No --> X2[Not eligible<br/>+ next eligible date + days remaining]
    I -- Yes --> Y{"Donations in last 12 months < cap?<br/>5 (M) / 3 (F)"}
    Y -- No --> X
    Y -- Yes --> OK[Eligible ✓<br/>final decision by the physician]
```

### Compatibility (who can give to whom)

| Patient needs | Can receive from |
|---|---|
| O− | O− |
| O+ | O−, O+ |
| A− | O−, A− |
| A+ | O−, O+, A−, A+ |
| B− | O−, B− |
| B+ | O−, O+, B−, B+ |
| AB− | O−, A−, B−, AB− |
| AB+ | everyone |

### Legal framework

| Text | What BloodLink does |
|---|---|
| **Law 03-94** — blood donation is voluntary and free | Notes mentioning money are refused; "asks for money" report suspends at once; notice shown everywhere |
| **Law 09-08 / CNDP** — personal data | Consent at sign-up; phone shown only to donors who accepted; donor position never returned (only a rounded distance); share card shows nothing by default; health data never cached on the device |
| **Medical responsibility** | BloodLink pre-screens only. The pre-check never refuses; the physician at the center decides; only the center confirms a donation |
| **Where blood is collected** | Always at a CRTS or hospital blood bank: every community request is linked to a verified center |

---

## 10. Shortage forecast

Every stock change is written to `stock_movements` (`IN`, `OUT`, `DONATION`). For each center and
blood type:

```
net use per day  = (2 × average of the last 7 days + average of the last 28 days) / 3
days left        = units in stock / net use per day       (none if collections cover use)
```

The 7-day part reacts quickly to a sudden rise (accident, surgery peak); the 28-day part avoids
over-reacting to one bad day. It is simple, explainable to the jury, and costs nothing (no AI service).

```mermaid
flowchart LR
    M[(stock_movements<br/>last 28 days)] --> R[Weighted daily net use]
    S[(blood_stocks<br/>units now)] --> D[days left = units / net use]
    R --> D
    D --> Q{Days left}
    Q -- "< 7" --> SH[🔴 SHORTAGE_SOON]
    Q -- "7 – 13" --> WA[🟠 WATCH]
    Q -- "≥ 14" --> OK[🟢 OK]
    Q -- "no net use" --> ST[⚪ STABLE]
    SH --> I[Invite eligible donors of the SAME type near the center<br/>max once a week per donor]
    SH --> AG[Tell the center agents]
```

Only the **exact** type is invited: an O− shortage is not solved by O+ donors.

---

## 11. Notifications and web push

```mermaid
flowchart LR
    E[Business event<br/>alert · accepted · confirmed · journey · reminder · shortage · verified] --> N["notify(userId, …, dedupeKey)"]
    N --> Q{dedupe_key already exists?}
    Q -- yes --> X[ignored: never sent twice]
    Q -- no --> DB[(notifications)]
    DB --> BELL[🔔 bell in the app]
    N --> P[push.js]
    P --> SUB[(push_subscriptions)]
    SUB --> WP[Web Push + VAPID]
    WP --> BS[Browser push service — free]
    BS --> SW[sw.js shows the notification<br/>even when the tab is closed]
```

- **Free**: standard Web Push with VAPID keys (`web-push` library). No Firebase, no SMS.
- Keys are generated once and stored in `app_settings` (or given with `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`).
- Users enable alerts from the bell ("Enable"); logging out removes the subscription, so a shared
  computer never receives the previous person's alerts.
- Expired subscriptions (HTTP 404/410) are deleted automatically.
- Supported by Chrome, Edge, Firefox, and Safari 16.4+ (iPhone: after "Add to Home Screen").

**PWA**: the app can be installed from the browser. The service worker caches only the app shell
(HTML, CSS, JS, icons); **API calls and health data are never cached**.

---

## 12. Security and privacy

```mermaid
flowchart TB
    IN[Incoming request] --> L1["helmet: CSP, nosniff, frame protection,<br/>no x-powered-by"]
    L1 --> L2["Body size limit 50 kb"]
    L2 --> L3["Rate limits<br/>API 300/min · login 20/15 min · posts 30/h"]
    L3 --> L4["JWT check (24 h, 30 days with remember me)<br/>httpOnly cookie or Bearer header"]
    L4 --> L5["Role check: DONOR / CENTER_AGENT / ADMIN"]
    L5 --> L6["Input validation in controllers<br/>types, lengths, phone, dates, enums"]
    L6 --> L7["Ownership checks<br/>author only · center of the request only"]
    L7 --> L8["Parameterized SQL (no string concatenation)"]
    L8 --> L9["Audit log of every sensitive action"]
```

| Topic | Measure |
|---|---|
| Passwords | bcrypt hashes, 8 characters minimum |
| Secrets | `JWT_SECRET` mandatory in production (the server refuses to start without it) |
| Errors | always JSON, never a stack trace |
| Privacy | phone hidden until a donor accepts; positions never exposed; share card private by default |
| Abuse | 3 open requests max, reports, moderation, money mentions refused |
| Audit | `audit_logs`, CSV export for the admin (CNDP requests) |

Known limit: the CSP still allows inline scripts (Tailwind CDN config and `onclick` handlers).
Removing `'unsafe-inline'` is planned once `app.js` is split into modules.

---

## 13. API reference

All calls go to the **gateway** (`http://localhost:3000`), which routes them to the owning service.
All responses are JSON: `{ "success": true, ... }` or `{ "success": false, "message": "..." }`.
Authenticated routes accept `Authorization: Bearer <token>` or the `bloodlink_token` cookie.

| Path prefix | Service |
|---|---|
| `/api/auth/*` | auth-service |
| `/api/community/centers` | inventory-service |
| `/api/community/*` | request-service |
| `/api/platform/public/config`, `/donor/*` (except alerts), `/center/donors/*`, `/center/appointments/*` | donor-service |
| `/api/platform/public/overview`, `/center/overview`, `/center/stock/*`, `/admin/centers/*` | inventory-service |
| `/api/platform/donor/alerts/*`, `/center/requests`, `/center/responses/*`, `/center/community*`, `/admin/moderation*` | request-service |
| `/api/platform/notifications*`, `/push/*` | notification-service |
| `/api/platform/admin/overview`, `/admin/audit.csv` | audit-service |
| `/api/health` | gateway (health of every service) |

Services also expose `/internal/...` routes to each other (protected by the internal token, never
routed by the gateway) and `/health`.

### Auth — `/api/auth`

| Method | Route | Access | Purpose |
|---|---|---|---|
| POST | `/register` | public (rate-limited) | Create a donor or center-agent account (`ref_code` optional) |
| POST | `/login` | public (rate-limited) | Get a JWT (`rememberMe` → 30 days) |
| POST | `/logout` | public | Clear the cookie |
| POST | `/forgot-password` | public (rate-limited) | Get a reset code |
| POST | `/reset-password` | public (rate-limited) | Set a new password with the code |
| GET | `/me` | signed in | Profile + live eligibility |
| PUT | `/profile` | signed in | Update profile |
| PUT | `/change-password` | signed in | Change password |

### Community requests — `/api/community`

| Method | Route | Access | Purpose |
|---|---|---|---|
| GET | `/public` | public | Anonymised open requests (shareable) |
| GET | `/centers` | signed in | Verified centers to choose from |
| GET | `/feed?scope=all\|compatible` | signed in | Open requests, compatibility, distance, my answer |
| GET | `/mine` | signed in | My requests with donors and counts |
| POST | `/` | signed in, any role | Create a request |
| POST | `/:id/respond` | signed in | `{ action: "ACCEPTED" \| "DECLINED" }` |
| POST | `/:id/responses/:responseId/arrived` | author | Donor arrived (signal, not medical) |
| POST | `/:id/close` | author / admin | `FULFILLED` or `CANCELLED` |
| POST | `/:id/report` | signed in | `{ reason: FAKE \| MONEY \| DUPLICATE \| OTHER }` |

### Platform — `/api/platform`

| Method | Route | Access | Purpose |
|---|---|---|---|
| GET | `/public/overview` | public | Landing page figures |
| GET | `/public/config` | public | Medical rules and legal notices |
| GET | `/notifications` | signed in | Latest notifications + unread count |
| POST | `/notifications/read` | signed in | Mark all as read |
| GET | `/push/key` | public | VAPID public key |
| POST | `/push/subscribe` | signed in | Save this browser's push subscription |
| POST | `/push/unsubscribe` | signed in | Remove it |
| GET | `/center/overview` | center, admin | Stock + forecast, requests, community, appointments, donations |
| POST | `/center/stock/adjust` | center, admin | `{ groupe_sanguin, delta, dispatched_to? }` |
| POST | `/center/requests` | center, admin | Create an urgent request |
| POST | `/center/responses/:responseId/confirm` | center, admin | Confirm a donation (urgent request) |
| POST | `/center/responses/:responseId/ineligible` | center, admin | Not eligible on site |
| POST | `/center/community-responses/:responseId/confirm` | center, admin | Confirm a community donation |
| POST | `/center/community-responses/:responseId/ineligible` | center, admin | Not eligible on site |
| POST | `/center/community/:id/verify` | center of the request, admin | "Verified by center" badge |
| GET | `/center/donors/lookup?code=BL00001` | center, admin | Check-in by donor code / QR |
| POST | `/center/donors/:donorId/donate` | center, admin | Record a walk-in donation |
| POST | `/center/appointments/:id/no-show` | center, admin | Mark a no-show |
| GET | `/donor/overview` | donor | Dashboard: eligibility, alerts, history, stats, journey, referral… |
| POST | `/donor/alerts/:requestId/respond` | donor | Answer a center alert |
| POST | `/donor/precheck` | donor | `{ answers: { unwell, medication, … } }` → GO / CHECK |
| PUT | `/donor/share-prefs` | donor | Privacy toggles of the share card |
| GET | `/donor/centers/:centerId/slots?date=` | donor | Free slots |
| POST | `/donor/appointments` | donor | Book `{ center_id, slot_date, slot_time }` |
| POST | `/donor/appointments/:id/cancel` | donor | Cancel |
| GET | `/admin/overview` | admin | National figures, pending centers, audit |
| POST | `/admin/centers/:centerId/approve` | admin | Approve a center |
| POST | `/admin/centers/:centerId/reject` | admin | Reject with a reason |
| GET | `/admin/moderation` | admin | Reported / suspended requests |
| POST | `/admin/moderation/:id` | admin | `{ action: RESTORE \| REMOVE }` |
| GET | `/admin/audit.csv` | admin | Audit log export |

### Example

```bash
# Sign in
curl -s -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"omar@bloodlink.ma","password":"BloodLink2026!"}'

# Ask for blood (use the token from the answer above)
curl -s -X POST http://localhost:3000/api/community \
  -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
  -d '{"patient_name":"Fatima","groupe_sanguin":"O-","unites_demandees":2,"urgence":"High",
       "hospital_name":"CHU Ibn Sina","center_id":1,"contact_phone":"+212600000000",
       "date_limite":"2027-01-10T18:00:00Z","relation":"FAMILY"}'
```

---

## 14. Tests and CI

```mermaid
flowchart LR
    P[git push / pull request] --> GA[GitHub Actions]
    GA --> N1[Node 20] & N2[Node 22]
    N1 & N2 --> I[npm ci] --> C[npm run check<br/>syntax of every JS file] --> T[npm test<br/>44 tests] --> AU[npm audit<br/>report only]
    T --> DK[docker compose build<br/>9 images]
```

The platform tests start **the gateway and the 8 services inside the test process**, each on its own
port with its own temporary database, talking over real HTTP; events use the in-memory driver of the
same event bus (same outbox and idempotency code as RabbitMQ). No Docker is needed to test.

| Test file | What it proves |
|---|---|
| `tests/rules.test.js` | 60/90-day intervals, yearly caps, age and weight, unknown sex, next eligible date, ABO/Rh tables, distances |
| `tests/events.test.js` | outbox → relay → delivery, an event delivered twice is processed once, a failing handler can be retried, circuit breaker, unreachable service → 503 |
| `tests/platform.test.js` | gateway (security headers, roles at the edge, forged identity headers ignored, internal routes closed); registration saga across auth + donor + matching + reward + notification; agent registration creates a PENDING center; full community flow (verified center, money refused, matching alerts, accept, verify, arrived, center confirms → **stock +1 by event**, recovery period seen by matching); MONEY report alerts admins; urgent request flow; blood journey; donor dashboard composition and **degraded mode when reward-service is stopped**; appointments; shortage forecast → only same-type eligible donors, once a week; admin dashboard + audit trail fed by every service; approval updates the agent by event; web push |

---

## 15. Zero-cost stack and deployment

| Need | Free choice | Paid option avoided |
|---|---|---|
| Services | Node.js + Express (9 processes) | — |
| Database | SQLite (one file per service) | managed databases |
| Message broker | RabbitMQ (open source, Docker) | managed queues |
| Containers | Docker / Docker Compose | — |
| Push notifications | Web Push + VAPID | Firebase paid tiers, SMS |
| Phone verification | "Verified by center" badge | SMS / OTP providers |
| Maps | Leaflet + OpenStreetMap | Google Maps API |
| Mobile app | PWA (install from the browser) | App Store / Play Store accounts |
| CI | GitHub Actions | paid CI |
| Styling | Tailwind CDN + Google Fonts | — |

### Deploying for the demo

```mermaid
flowchart LR
    GH[GitHub repo] -- "git pull" --> HOST["One machine with Docker<br/>(school PC, free VM, laptop)"]
    HOST --> DC["docker compose up --build -d<br/>JWT_SECRET=… INTERNAL_TOKEN=…"]
    DC --> VOL[("one volume per service")]
    USERS["Phones & laptops"] -- "HTTPS → :3000" --> DC
```

- Set a random `JWT_SECRET` (32+ characters) and `INTERNAL_TOKEN` in `.env` before a public demo.
- Web push and PWA installation need **HTTPS** (localhost is allowed for development): put the
  gateway behind a free reverse proxy / tunnel with TLS.
- Data lives in Docker volumes (`docker compose down` keeps them, `docker compose down -v` resets the demo).
- Free tiers change often: check the host's current limits before the defence.

---

## 16. Configuration

Copy `.env.example` to `.env` (never commit `.env`). Docker Compose reads it; with `npm start`, export
the variables in your shell. Everything is optional in development.

| Variable | Default | Used by | Purpose |
|---|---|---|---|
| `PORT` | 3000 … 3008 | each process | HTTP port (set by `npm start` / compose) |
| `JWT_SECRET` | dev secret | gateway, auth | Token signing key (32+ characters in production) |
| `INTERNAL_TOKEN` | dev token | all services | Signs identity headers between services |
| `RABBITMQ_URL` | `amqp://bloodlink:bloodlink@localhost:5672` | all services | Event broker |
| `BUS_DRIVER` | `amqp` | all services | `memory` = single process (tests) |
| `DATA_DIR` | `services/<name>/data` | all services | Where the service's SQLite file lives |
| `AUTH_URL` … `AUDIT_URL` | `http://localhost:3001` … `3008` | callers | Service discovery |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | generated | notification | Web push keys |
| `VAPID_SUBJECT` | `mailto:admin@bloodlink.ma` | notification | Contact for push services |
| `BL_INTERVAL_DAYS_M` / `BL_INTERVAL_DAYS_F` | `60` / `90` | donor, matching | Days between donations |
| `BL_MAX_PER_YEAR_M` / `BL_MAX_PER_YEAR_F` | `5` / `3` | donor, matching | Yearly cap |
| `BL_MIN_AGE` / `BL_MAX_AGE` | `18` / `65` | donor, matching | Age range |
| `BL_MIN_WEIGHT_KG` | `50` | donor, matching | Minimum weight |

---

## 17. Roadmap

| Status | Item |
|---|---|
| ✅ | Community requests, medical rules, appointments, pre-check, QR check-in, blood journey |
| ✅ | Share card, referrals, moderation, audit export |
| ✅ | Shortage forecast, "Verified by center", PWA, free web push, security, tests + CI |
| ⏳ | Split `app.js` into modules, remove `'unsafe-inline'` from the CSP |
| ⏳ | French / Arabic interface (right-to-left) |
| ⏳ | Team challenges (university, company) with regularity scores |
| ⏳ | National dashboard for the Ministry of Health / CNTS |
| ✅ | Microservices: gateway + 8 services, database per service, RabbitMQ events (outbox, idempotency, DLQ), sagas, API composition, circuit breaker, Docker Compose |
| ⏳ | Keycloak instead of auth-service, PostgreSQL/PostGIS per service, OpenTelemetry traces (see [5.14](#514-relation-to-the-specification-and-the-team-branch)) |

Details, user stories and sprint plan: [PLANNING.md](PLANNING.md).

---

## 18. Team

EMSI — Projet de Fin d'Année · BloodLink v2

| Member | Role |
|---|---|
| Mouad Abbassid | |
| Mohamed | |
| Amine | |

> BloodLink pre-screens donors and organizes the donation journey. It does **not** replace a medical
> opinion: the final decision always belongs to the physician of the transfusion center.
