# #577 Stage 3: jobs and AI tools run as a user

- Issue: https://github.com/sirloinbh/study-log/issues/577 (epic sirloinbh/project-standards#1321)
- Branch: `feat/577-user-scope-jobs`

## Purpose

After stage 2 the database role still skips row-level security because the reminder job, the AI tools and the file sweep ran without a user. This stage gives each one a user, so the non-owner role can be created (a user step, not done here).

## Changes

- `backend/src/user-scope.ts`: `scopedPool` takes who the user is; `userPool(pool, id)` fixes one user; `runAsUser`; `toolsAsCaller` runs each AI tool as the user its signed call names (`caller.owner`): read tools inside `runAsUser`, write tools set `app.user_id` on their transaction.
- `backend/src/server.ts`: the reminder job (the owner's) runs through `userPool(pool, OWNER_USER_ID)`.
- `backend/src/app.ts`: with the sign-in on, the AI tools are wrapped with `toolsAsCaller`.
- `backend/src/file-sweep-cli.ts`: refuses a role that row-level security applies to (it would see no file rows and report every file as orphaned). `FILE_SWEEP_DATABASE_URL` names a role that skips it; the default is `DATABASE_URL`.

## Not done

- Creating the non-owner database role and switching `DATABASE_URL` to it: user step (server and `.env`). Set `FILE_SWEEP_DATABASE_URL` to the current role first.
- The owner-only paths (`/level`, `/calendar-sync`) and the single-owner tables stay as they are.

## Verification

- `backend/test/user-scope.test.ts`: two new tests (fixed-user pool, tool wrapper).
- `tsc`, eslint, prettier; CI runs the full suite and e2e.
