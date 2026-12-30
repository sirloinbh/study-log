# #845 Google Calendar sync on the managed files

Issue: https://github.com/sirloinbh/study-log/issues/845 (central: sirloinbh/project-standards#1723)

## Why

home needs the same Google client, token cipher and sync plan. They moved to a central template, so this repo no longer keeps its own copy.

## What changed

- `google-calendar.ts`, `calendar-crypto.ts` and `calendar-sync-plan.ts` in `backend/src/` are deleted. `calendar-sync.ts`, `app.ts` and the tests import the managed files in `backend/src/standard/`.
- The calendar name and the source names (`schedule_item`, `review`, `exercise_review`), which the managed files do not know, are in `calendar-sync.ts`.

Nothing changes for the user: the requests to Google, the event ids (#782), stored tokens and messages are the same. There is no migration and nobody has to connect again.

## Tests

- The existing calendar tests stay. Only their imports and the way the stand-in for Google is passed changed.
- New: the event ids made by the old code are written out, and the message for a missing calendar still names "Study log".
