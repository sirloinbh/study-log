# #577 Stage 1: tell Postgres who is asking (user scope plumbing)

- Issue: https://github.com/sirloinbh/study-log/issues/577 (epic sirloinbh/project-standards#1321)
- Branch: `feat/577-user-scope-plumbing`

## Purpose

Every request's queries run on a connection whose `app.user_id` is the signed-in user. This is the base the row-level security policies of the next stage read. This stage changes no table and no query, so it is safe to deploy.

## Changes

- `backend/src/user-scope.ts`: `userScope` (keeps `req.user.id` for the request; 401 with no user; `/api/health` passes), `scopedPool` (sets `app.user_id` on every connection a request uses and resets it on release, destroying a connection that cannot be reset).
- `backend/src/app.ts`: with the sign-in on, routes get the scoped pool and `userScope` runs right after it. A local run without sign-in, tests with a fake pool, and jobs started in `server.ts` keep the plain pool.
- `backend/test/user-scope.test.ts`: four tests with a fake pool.

## Next stages (same issue, held for the user's merge confirmation)

1. Migration for the plain tables: `user_id`, owner backfill, indexes, row-level security, cross-user tests, scoping `GET /api/export` (project-standards#1631).
2. Single-row tables (timer, calendar connection, goal settings, settings keyed by name or date) and background jobs.

## Verification

- `tsx --test test/user-scope.test.ts`: 4 pass, 0 fail
- `tsc -p tsconfig.check.json`, `eslint --max-warnings 0` and `prettier --check` on the changed files: clean
- Full test suite and e2e: run by CI.
