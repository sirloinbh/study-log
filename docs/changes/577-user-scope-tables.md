# #577 Stage 2: user_id and row-level security on the tables of user data

- Issue: https://github.com/sirloinbh/study-log/issues/577 (epic sirloinbh/project-standards#1321; also project-standards#1631)
- Branch: `feat/577-user-scope-tables`

## Purpose

Every table of user data gets a `user_id` and a row-level security policy, so one user cannot read or change another's rows. Builds on stage 1 (`app.user_id` set per request).

## Changes

- `database/migrations/049_user_scope.sql`: for 23 tables, adds `user_id` (default: the connection's `app.user_id`, else `'local'`), gives the existing rows to the owner (database setting `app.owner_id`; the file fails and changes nothing when rows exist and it is not set), `NOT NULL`, an index, `ENABLE` and `FORCE ROW LEVEL SECURITY`, and one policy `<table>_user_isolation`. The "one per person" keys of retrospectives, coding problems, coding goal lists and coding topic notes now include `user_id`; the three `ON CONFLICT (site, problem_key)` and the retrospective one follow.
- Shared on purpose, no `user_id`: `holiday_years`, `holidays`, `app_settings`, the central Level module tables. Single-owner until stage 3: `calendar_connection`, `calendar_events`, `reminder_sends`.
- `backend/src/user-scope.ts`: `dbIsolated` (is the role subject to row-level security), `accessFromEnv` (refuses to start without `OWNER_USER_ID` when it is not), and `userScope(access)`: while the role skips row-level security only the owner is let in; `/level` and `/calendar-sync` are the owner's alone either way.
- `backend/src/export-all.ts`, `export.ts` (project-standards#1631): the full export of another user holds only their rows; the single-owner tables are empty in it.
- `backend/src/app.ts`: the calendar sync after a change runs only for the owner. `server.ts` reads the access rule. `compose.yaml` passes `OWNER_USER_ID`.
- `backend/test/user-scope.integration.test.ts`: with a real non-superuser role, user B cannot list, delete or export user A's rows; a non-owner gets 403 on a role that skips row-level security; every table is either shared on purpose or scoped with a forced policy.

## Before the merge (user steps, in this order)

1. On the server: `ALTER DATABASE study SET app.owner_id = '<owner's shared-auth user id>'`.
2. In `/opt/study-log/.env`: `OWNER_USER_ID=<the same id>`. Without it the new API refuses to start and the deploy rolls back.

## Not done (stage 3)

- Reminder job, calendar sync and the AI tools run without a request user. Until they get one, the database role must stay one that skips row-level security (the current compose user). The non-owner role is a user step after stage 3.

## Verification

- Local Postgres 17: `tsx --test test/*.test.ts` 499 tests; after fixing one assertion on the changed `ON CONFLICT` text, `user-scope.integration.test.ts` and `coding-goals.test.ts` pass. CI runs the full suite.
- `tsc -p tsconfig.check.json`, eslint (src and test), prettier: clean.
