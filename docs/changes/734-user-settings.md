# #1327 Pilot: per-user settings and the first-run guide

- Central issue: https://github.com/sirloinbh/project-standards/issues/1327 (pilot app; other apps follow after their stage-2 per-user PR)
- Branch: `feat/734-user-settings`

## Changes

- `database/migrations/052_user_settings.sql`: the `user_settings` table (body of `USER_SETTINGS_SQL`) with forced row-level security on `app.user_id`. No backfill: a user who saved nothing reads the owner's defaults (Asia/Seoul, kg, KRW), so nothing changes for the owner. Creates a table only; no existing rows change.
- `backend/src/app.ts`: mounts `settingsHandlers(pool)` at `GET` and `PUT /api/settings` (the scoped pool, after the sign-in). `backend/src/openapi.ts` and `docs/openapi.json` describe both.
- `frontend/src/first-run-guide.tsx`: until `saved` is true, shows the welcome screen, then the settings form with the browser's time zone filled in. "Skip for now" is remembered in this browser. A failed load never blocks the app. Wrapped around the shell in `app.tsx`.
- Empty states: History gets a description and a "Log a session" action, Textbooks a description pointing at the form, Reviews uses `EmptyState` instead of a bare paragraph.
- `backend/src/export-all.ts`, `docs/export-format.md`: `user_settings` is in the full export (own row only, by row-level security).
- Tests: `backend/test/user-settings.integration.test.ts` (defaults, per-user isolation, 400 on a bad value; needs a test DB), `frontend/src/first-run-guide.test.tsx`.

## Not done

- `trackAction('onboarding-done')`: study-log has no `lib/feedback.ts` yet (the feedback feature is off here).
- Nothing in the app formats dates or amounts with these settings yet; study-log shows no weights or money. The time zone is stored for the app to adopt.

## Rollback

Revert the PR; the table is unused by older code and can stay (`DROP TABLE user_settings` removes it).
