# #781 Start the first calendar sync, and do not make the browser wait for one

Issue: https://github.com/sirloinbh/study-log/issues/781

## Why

After connecting, the page said the schedule was syncing, but nothing had started a sync. "Sync now" sent every event one after another inside the request, so a long schedule passed the 30 seconds the browser waits and looked failed while the server went on.

## What changed

- The Google sign-in callback starts the first sync once the connection is saved.
- `POST /api/calendar-sync/sync` starts a sync and answers 202. It still answers 409 without a connection and 503 without the server settings.
- `GET /api/calendar-sync/status` also has `syncing` and `lastResult`. The page asks for it every 2 seconds while a sync runs, then says what was added, moved and removed, or why it failed.
- Three Google calls run at a time instead of one. After a failure no new call starts, and the running ones are saved first, so the next sync does not make an event twice.

## Choices

- The issue suggested to watch `lastSyncedAt` and `lastError`. A sync that fails twice with the same message changes neither, so the status says itself whether a sync is running. This is kept in memory, like the queue of syncs; after a restart in the middle the page says the sync stopped before it finished.
- Three calls, because Google allows 600 a minute for one person.

## Tests

- `calendar-sync.integration.test.ts`: the first sync after connecting, 202 while Google is still busy, the outcome in the status, a failure, and at most three calls at a time.
- `calendar-sync.test.ts`: a failure stops new items and waits for the running ones.
- `calendar-sync.test.tsx`: following a sync to its counts, after connecting too; a failure and a sync that stopped.

Run locally: these files and `user-scope-calendar.integration.test.ts` against PostgreSQL 17, lint on the changed files, both typechecks and the build passed. The rest of `npm run check` is left to CI because this PC is short of memory. No real Google account was used.

Real Chrome at 390x844 and 1440x900, with the built app and mock API answers: "Sync now" shows Syncing, then the counts. No page errors or sideways scroll.
