# #577 Stage 3: per-user calendar link, calendar events and reminder claims

- Issue: https://github.com/sirloinbh/study-log/issues/577 (epic sirloinbh/project-standards#1321)
- Branch: `feat/577-user-scope-calendar-reminders`

## Purpose

After stages 1 and 2, `calendar_connection`, `calendar_events` and `reminder_sends` were still single-owner and the API closed `/calendar-sync` to everyone but the owner. This stage gives them a `user_id` so each user links their own Google calendar.

## Changes

- `database/migrations/050_user_scope_calendar_reminders.sql`: `user_id` (default `app.user_id`, else `'local'`), owner backfill (`app.owner_id`, as in 049), `NOT NULL`, index, forced row-level security and a policy for the three tables. Keys follow the user: `calendar_connection` PK `(user_id)` (the `id = 1` column stays, no longer the key), `calendar_events` PK `(user_id, source, source_id)`, `reminder_sends` PK `(user_id, send_date)`.
- `backend/src/calendar-sync.ts`: the sync runner keeps one queue and one debounce timer per user and runs each sync as the user who triggered it; the schedule-read throttle is per user; the change hook takes the user when the request starts. `ON CONFLICT` follows the new keys.
- `backend/src/app.ts`, `user-scope.ts`: the calendar sync hook and `/calendar-sync` are no longer owner-only. `/level` stays the owner's (central module tables).
- `backend/src/export-all.ts`: `calendar_events` and `reminder_sends` are now in each user's export (own rows only).
- Tests: `backend/test/user-scope-calendar.integration.test.ts` (non-superuser role: user B sees no link of user A, cannot sync or disconnect it, links their own; reminder claims are per user); the "every table is scoped or shared on purpose" test now covers the three tables.

## Not done

- The reminder email stays the owner's: its addresses come from `REMINDER_EMAIL_TO/FROM` (one pair), so the job still runs as the owner only. A per-user address needs a settings screen: a follow-up.
- `/level` and the Level module tables stay single-owner (central module).
- This app has no in-app restore route, so the project-standards#1631 restore helper is not needed here.
- Creating the non-owner database role and switching `DATABASE_URL` is still a user step (see 577-user-scope-jobs.md).

## Rollback

The migration only adds columns, indexes, policies and changes keys; no row is deleted. A fresh `pg_dump` is taken before each deploy (`/var/backups/study/*-predeploy.sql.gz`). To roll back: redeploy the previous commit (the old code ignores `user_id`; the old `ON CONFLICT (id)` needs the old key, so restore the dump if the old code must run).

## Verification

- Local Postgres 17: all 504 backend tests pass (`node --import tsx --test test/*.test.ts` in `backend/`), including the new integration test and migration 050.
- `tsc -p tsconfig.check.json`, eslint and prettier on the changed files: clean. CI runs the frontend tests and e2e.
