# BloodLink v2 — Blood donation network (Morocco)

**Web only, zero cost.** Node.js · Express · SQLite · JWT · Tailwind (CDN). Same structure as the original `blood` project, plus
**community blood requests**: any signed-in user (donor, center agent or admin — everyone at the same level)
can ask for blood for themselves or a relative, and compatible donors nearby can answer.

## Run

```bash
npm install     # node_modules is already copied, only needed on a fresh clone
npm start       # http://localhost:3000  (PORT=4000 npm start also works)
npm test        # 28 automated tests (eligibility, community flow, forecast, security, push)
npm run check   # syntax check of every server and browser JS file
```

Copy `.env.example` to `.env` before deploying; `JWT_SECRET` is mandatory when `NODE_ENV=production`.

The SQLite file `bloodlink.db` is created and seeded on first start. Delete it to reset the demo data.

Demo accounts (password `BloodLink2026!`): `donneur@bloodlink.ma`, `salma@bloodlink.ma`, `omar@bloodlink.ma`,
`centre@bloodlink.ma`, `admin@bloodlink.ma`.

## Structure

```
src/
  server.js                 Express app, mounts /api/auth, /api/platform, /api/community
  config/db.js              SQLite schema + seed
  middleware/auth.js        JWT (Bearer or cookie), requireRole()
  controllers/              authController, platformController, communityController (new)
  routes/                   authRoutes, platformRoutes, communityRoutes (new)
  config/medicalRules.js    Moroccan donation rules (60/90 days, 5/3 per year, age, weight) + legal notices
  services/                 notify.js (in-app notifications), matching.js, donorStats.js, scheduler.js (every 6 h)
  utils/                    eligibility.js (ABO/Rh + eligibility), geo.js (new, Haversine)
public/
  index.html, js/app.js, css/styles.css
```

## Community requests (new)

| Method | Route | Who |
|---|---|---|
| GET | `/api/community/public` | anyone (anonymised, shareable) |
| GET | `/api/community/feed?scope=all\|compatible` | signed in |
| GET | `/api/community/mine` | signed in |
| POST | `/api/community` | signed in — any role |
| POST | `/api/community/:id/respond` | signed in, compatible + eligible to accept |
| GET | `/api/community/centers` | signed in (verified centers to choose from) |
| POST | `/api/community/:id/responses/:responseId/arrived` | request author: "donor arrived" (not a medical confirmation) |
| POST | `/api/community/:id/close` | request author (or admin) |
| POST | `/api/community/:id/report` | signed in |

Every request is linked to a **verified blood center**: donors go there, and only the center agent can
confirm a donation (`POST /api/platform/center/community-responses/:id/confirm`).

Safeguards: max 3 open requests per user, phone shown only to donors who accepted, notes mentioning money are
refused (Law 03-94), automatic expiry at the deadline, suspension after 3 reports (or 1 "asks for money"
report) with an admin moderation queue, audit log for every action.

## v2 features

| Feature | Where |
|---|---|
| Sex-based eligibility (60/90 days, max 5/3 per year) | `config/medicalRules.js`, `utils/eligibility.js` |
| Pre-donation check (7 questions, never a refusal) | donor dashboard → `POST /api/platform/donor/precheck` |
| Appointments (hourly slots, 4 per slot, reminder the day before) | `GET /donor/centers/:id/slots`, `POST /donor/appointments` |
| Map of centers (Leaflet / OpenStreetMap) | donor dashboard |
| Donor card with QR code, check-in by code at the center | `GET /center/donors/lookup?code=BL00001`, `POST /center/donors/:id/donate` |
| "Where did my blood go?" | center removes a bag with a hospital name → donors notified (FIFO) |
| Strava-style share card (story or transparent sticker), privacy off by default | donor dashboard → canvas PNG + Web Share |
| Referral link `/?ref=BL00001` | register counts invited / donated friends |
| In-app notifications (bell) | `GET /api/platform/notifications` |
| Moderation queue + audit CSV export | admin dashboard |
| **Shortage forecast** ("O− empty in ~3 days") + invitation of eligible same-type donors, once a week | `services/forecast.js`, stock cards, scheduler |
| **"Verified by center"** badge on community requests (free alternative to SMS checks) | `POST /api/platform/center/community/:id/verify` |
| **Installable web app (PWA)**, app shell works offline (health data is never cached) | `public/manifest.webmanifest`, `public/sw.js` |
| **Free web push** (VAPID, no Firebase): alerts even when the tab is closed | bell → "Enable"; `/api/platform/push/*`, `services/push.js` |
| **Security**: helmet + CSP, rate limits (login 20/15 min, posts 30/h, API 300/min), 50 kb body limit, JSON errors | `middleware/security.js` |
| **CI**: syntax check + tests on Node 20 and 22 for every push / pull request | `.github/workflows/ci.yml` |

The rules can be adjusted with environment variables (`BL_INTERVAL_DAYS_M`, `BL_INTERVAL_DAYS_F`,
`BL_MAX_PER_YEAR_M`, `BL_MAX_PER_YEAR_F`, `BL_MIN_AGE`, `BL_MAX_AGE`, `BL_MIN_WEIGHT_KG`) once validated
with the CNTS.

## Zero-cost stack

| Need | Free choice |
|---|---|
| Push notifications | Web Push + VAPID (`web-push`), delivered free by the browsers' push services |
| Maps | Leaflet + OpenStreetMap tiles (fair use; switch to a self-hosted tile server if traffic grows) |
| Database | SQLite file (one file, no server) |
| CI | GitHub Actions (free for public repos, 2,000 min/month for private ones) |
| Hosting for the demo | any free Node host with a persistent disk for `bloodlink.db`, or a PC on the school network |
| SMS / WhatsApp | not used (paid); replaced by web push + "Verified by center" |

See [PLANNING.md](PLANNING.md) for the requirements, revised sprint plan, demo scenario and the
implementation status (§12).
