# Study Log

A personal web app for recording what I study and for how long, and for looking back at how the learning is going: study sessions, textbooks with their chapters and exercises, spaced reviews, schedules, algorithm practice and retrospectives in one place.

![Dashboard on a desktop screen](docs/images/dashboard-desktop.png)

## Why

Studying across several textbooks and algorithm sites leaves the record scattered: notes in one place, time in another, and nothing that says what to review today. Study Log keeps one record, schedules the reviews from it, and shows the pattern back (streaks, finished chapters, goal progress) so the next week can be planned from facts.

There is one user, the owner. The screenshots use sample data only.

## Screenshots

| History on a desktop screen                          | History on a phone                                |
| ---------------------------------------------------- | ------------------------------------------------- |
| ![History, desktop](docs/images/history-desktop.png) | ![History, phone](docs/images/history-mobile.png) |

## Demo

The app is private and has no public demo. It is signed in through the shared sign-in service when it runs in Docker; the development run has no login.

## Key features

- **Study log and history:** sessions with start and end time, status, understanding and goal achieved; each log can finish several chapters or sections of a textbook.
- **Textbooks:** chapters and sections, exercises with answers and original files (PDF or photo), text extraction from files, translation, and AI feedback on attempts.
- **Reviews:** spaced review rounds for finished chapters and for exercises, with due dates and snooze.
- **Schedules:** study plans with items per day, holidays taken into account, and a one-way sync to a Google Calendar.
- **Algorithms:** a problem log (Baekjoon, LeetCode, other) with attempts, code and memos, tier and tags from solved.ac, and goal lists imported from an Excel file.
- **Dashboard and level:** finished trend, heatmap, study streak, daily goal, and level plans with sub-goals.
- **Retrospectives:** weekly and monthly notes with an AI-drafted start.
- **Reminders and export:** reminder e-mails, and downloads of the study logs (CSV), exercises and retrospectives (Markdown), and everything as one JSON file ([format](docs/export-format.md)).

## Architecture

```text
browser (React + Vite + TypeScript)
   |  /api (JSON)
Express + Zod  --  pg  -->  PostgreSQL 17
   |                         (migrations in database/migrations)
   +-- S3 (uploaded files), Anthropic API, Google Calendar, SES, solved.ac, LeetCode
```

- **Frontend:** React, Vite, TypeScript, the shared design system components, one lazily loaded chunk per page.
- **Backend:** Express with Zod validation, plain SQL through `pg`; each feature is split into routes, a service for the rules and a queries file for the SQL.
- **Database:** PostgreSQL 17, forward-only SQL migrations, the schema and the list of exported tables kept in step by tests.
- **Deployment:** Docker Compose on a server. Every CI-green commit on `main` is deployed by a pull-based autodeploy timer, and new migrations run on the production database. Database dumps are taken daily and checked by a weekly restore test.
- **Layout:** `frontend/`, `backend/`, `database/`, `deploy/`, `e2e/`, `docs/`; npm workspaces in one repository.

## Technical highlights

- **API contract:** `docs/openapi.json` is generated from one table of operations in `backend/src/openapi.ts`, and a test fails when a registered route is missing from it or the other way round.
- **Safe retries:** create requests carry an `Idempotency-Key`, so a double submit or a retried request does not create a second record.
- **Migrations:** the runner records a checksum per file, refuses a new file that sorts before one already applied, and runs each file in a transaction.
- **Complete export:** `GET /api/export/all.json` streams every table from one read-only snapshot in batches, and a contract test fails when a migration adds a table that the export does not list ([format](docs/export-format.md)).
- **Bounded external work:** extraction, translation and AI calls go through fixed slots that answer 503 when full, so work does not pile up in memory or on a paid API.
- **Tests:** unit tests per layer, DB integration tests against a real PostgreSQL, Playwright browser checks, and a standards check in CI.

## Run

### Development run

This is the way to try the app from this repository alone. It has no sign-in and listens only on this computer.

```sh
cp .env.example .env            # set the database password, in both places
export NODE_AUTH_TOKEN=...      # a GitHub token that can read packages, for the @sirloinbh packages
npm ci
docker compose up -d --wait db
npm run db:migrate              # creates the tables; run it again after pulling new migrations
npm run dev
```

Vite http://localhost:5202, API http://localhost:3102/api/health, host DB port 15402. `AUTH_DISABLED=1` in `.env` lets the API start without the sign-in. Data lives in the `study-log-data` volume; `docker compose down -v` deletes it.

### Docker run

The containers run as on the server, with the sign-in on, so they also need:

- the shared sign-in service ([shared-auth](https://github.com/sirloinbh/shared-auth)) running on the `shared-auth` network,
- `OWNER_USER_ID` in `.env`: your user id in shared-auth. The API refuses to start without it.

```sh
docker network create shared-auth    # only if shared-auth has not made it
docker network create shared-ai
docker compose build                 # needs NODE_AUTH_TOKEN, as above
docker compose run --rm -v "$PWD/database/migrations:/app/database/migrations:ro" api node dist/migrate.js
docker compose up -d --wait
```

Open http://localhost:8102.

## More

- How to build, test and change the app: [CONTRIBUTING.md](CONTRIBUTING.md)
- Instructions for AI agents: [AGENTS.md](AGENTS.md) · [CLAUDE.md](CLAUDE.md)
- [DB](database/README.md) · [Export format](docs/export-format.md) · [Change records](docs/changes/README.md) · [Daily logs](docs/daily/README.md) · [Next steps](docs/next-steps/README.md)
