# #782 A lost Google Calendar insert makes no second event

Issue: https://github.com/sirloinbh/study-log/issues/782

## Why

The sync saved an event only after Google answered with its id. When Google made the event but the answer was lost (a timeout, or an API restart before the save), the app did not know the event, and the next sync made a second one.

## What changed

- The app chooses the event id: a SHA-256 of the calendar, the kind and id of the item, and a generation number. Every try for the same item sends the same id. Hex digits are within the characters Google allows (`a-v`, `0-9`).
- Google answers 409 when it already has the id. The sync then reads the event. If it is there, an earlier insert went through: the event is brought up to date and saved. If it was deleted, the next generation is tried, because Google keeps the id of a deleted event in use.
- Events made before this change keep the ids Google gave them. There is no migration.

## Limits

- An item that is completed or deleted between the lost insert and the next sync is no longer looked for, so its one stray event stays in Google.
- The calendar id is part of the hash. Connecting again makes a new calendar, so its ids are new too.
- After 100 deleted events of one item the sync reports an error instead of trying more ids.

## Tests

- `calendar-sync.test.ts`: the id is the same on every try and different per calendar, item and generation; 409 updates an event that is there and moves on from a deleted one; endless refusals end with an error.
- `calendar-sync.integration.test.ts`: an insert whose answer is lost, then a sync after the day moved, leaves one event and one row; an event deleted by hand is made again once.

Run locally: these two files and `user-scope-calendar.integration.test.ts` against PostgreSQL 17 (20 passed, none skipped), the backend typecheck, and lint on the changed files. The rest of `npm run check` is left to CI because this PC is short of memory. No real Google account was used; the 409 and deleted-event answers follow Google's API reference.
