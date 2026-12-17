# Contributing to BloodLink

Rules for everyone on the team. Short version: **never work on `main`; one branch per feature; small commits; a pull request reviewed by someone else.**

Before starting, read [docs/STATUS.md](docs/STATUS.md) to see where the project is and what is free to take.

## 1. Set up git once

GitHub credits your commits only if their email is linked to your GitHub account (Settings → Emails).
Otherwise you will not appear as a contributor.

```bash
git config user.name  "Your Name"
git config user.email "the-email-on-your-github-account"   # or ID+username@users.noreply.github.com
```

## 2. Branches

`main` always works: it builds, tests pass, and the demo runs. Nobody commits or pushes to it directly.

1. Start from an up-to-date `main`:
   ```bash
   git switch main
   git pull
   git switch -c feat/donor-location
   ```
2. Name the branch after what it does:

   | Prefix      | For                                  | Example                       |
   | ----------- | ------------------------------------ | ----------------------------- |
   | `feat/`     | a new feature or screen              | `feat/reward-service`         |
   | `fix/`      | a bug fix                            | `fix/socket-404`              |
   | `docs/`     | documentation, report, diagrams only | `docs/uml-scenario-a`         |
   | `chore/`    | tooling, CI, dependencies, infra     | `chore/jenkins-sonar`         |
   | `refactor/` | code change with no behaviour change | `refactor/request-repository` |

3. One branch = one feature. Keep it short-lived (a few days). If `main` moves meanwhile, bring it in:
   ```bash
   git fetch
   git merge origin/main
   ```

## 3. Commits

- Commit **as you go**, in small steps that each make sense on their own (one service or one part at a time), not one huge commit at the end.
- Message: a short first line saying what changes (imperative, ≤ 72 characters), then, if useful, a blank line and the why.
  ```
  Donor service: warn when the profile has no location

  Without a map point the donor can never be matched.
  ```
- Never commit `.env` files, passwords, tokens, `node_modules`, `coverage`, `generated` or `dist`. Use the `.env.example` files.
- Before each commit, make sure these pass:
  ```bash
  npm run lint
  npm test
  ```

## 4. Pull requests

1. Push your branch:
   ```bash
   git push -u origin feat/donor-location
   ```
   Then open a pull request into `main` on GitHub.
2. In the description, say what changes, how to test it, and which requirement it covers (e.g. `D-02`, `Scenario A`).
3. **Another member reviews and approves** before it is merged. The author does not merge without a review.
4. Merge only when Jenkins is green. Delete the branch after merging.
5. Update [docs/STATUS.md](docs/STATUS.md) in the same pull request when your work finishes or starts something on the list.

## 5. Definition of done

A feature is done when:

- the business logic has Jest tests and `npm test` passes;
- `npm run lint` is clean;
- it works through the gateway (`npm run dev`, or `docker compose up`);
- a new or changed event is in [`packages/events/src/catalog.ts`](packages/events/src/catalog.ts) **and** [docs/events.md](docs/events.md);
- a database change comes with a Prisma migration (never edit an applied migration; add a new one);
- the user-facing texts exist in **French and Arabic** (`apps/web/src/locales`);
- the README or docs are updated if the way to run or use it changed;
- [docs/STATUS.md](docs/STATUS.md) is updated.

## 6. Code conventions

- TypeScript everywhere, stack from the cahier des charges: Express services, Prisma + PostgreSQL/PostGIS, MongoDB for notifications, RabbitMQ events, Keycloak auth, React + Vite + Tailwind web app.
- A new service copies the donor-service layout: `routes.ts` → `service.ts` → `model.ts` → `prismaRepository.ts`, with an in-memory `testing.ts` for tests (see "How a service is built" in the [README](README.md)).
- Services talk to each other through RabbitMQ events, or through `ResilientClient` for synchronous calls. A service never reads another service's database.
- Validate every input with zod. Errors use the shared format `{ error: { code, message } }`.
- Shared rules (blood compatibility, eligibility, forecast) go in `packages/domain`, with tests.
