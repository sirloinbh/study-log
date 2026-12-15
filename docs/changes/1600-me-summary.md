# #1600 Standard `GET /api/me/summary` for the account center

- Issue: https://github.com/sirloinbh/project-standards/issues/1600 (epic sirloinbh/project-standards#1588)
- Branch: `feat/1600-me-summary`

## Purpose

The account center shows "my apps" without reading app content. study-log answers one standard call with the counts and last activity of the signed-in user's records.

## Changes

- `backend/src/app.ts`: `registerMeSummary` (the managed `standard/me-summary.ts`) counts `study_logs`, `textbooks`, `exercises`, `exercise_attempts`, `coding_problems`, `retrospectives`, `reviews` and `schedules`, and serves `GET /api/me/summary` for the signed-in user. The service route `GET /internal/users/:userId/summary` for shared-auth exists only when `ME_SUMMARY_TOKEN` is set.
- `backend/src/server.ts`, `compose.yaml`: pass `ME_SUMMARY_TOKEN` (empty by default).
- `backend/src/openapi.ts`, `responses-stats.ts`, `docs/openapi.json`: the new operation and its response.
- `backend/test/me-summary.integration.test.ts`: with a role that row-level security applies to, user B's summary counts none of user A's rows, the answer holds no row content, no session is 401, and the service route needs the token.

## User step (not done here)

- `ME_SUMMARY_TOKEN`: one random value in SSM and the server `.env`, and the same value in shared-auth's config (#1601). Without it only the signed-in route exists.

## Verification

- `tsc`, eslint, prettier, `openapi.test.ts`, `sign-in.test.ts`; the integration test needs the CI database.
