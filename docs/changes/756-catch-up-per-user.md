# #756 Run the daily schedule catch-up for each user

Issue: https://github.com/sirloinbh/study-log/issues/756

## Why

The daily move of overdue schedule days remembered one day for the whole process. Nothing is wrong while the owner is the only user and the database role skips row-level security. Once the role is switched, the first user of the day would have their days moved and every other user would be skipped until the next day.

## What changed

- `schedules/service.ts`: the finished day and the running state are kept per user, and the catch-up runs as the user whose request started it.
- `retrospectives.ts`: the list of drafts being written has the user in its key. Before, a second user got a 409 for a month another user was drafting.

The database role is not switched here. That stays a separate step for the owner.

## Tests

- `user-scope.integration.test.ts`: two users under a role that row-level security applies to. Each gets their own catch-up, also at the same time on the next day, and each can draft the same month, while one user still cannot start the same draft twice. Both parts failed without their fix: the second user's day was not moved, and the second draft got a 409.

Run locally: this file and the other schedule and retrospective tests listed in the PR against PostgreSQL 17, lint on the changed files and the backend typecheck passed. The rest of `npm run check` is left to CI because this PC is short of memory.
