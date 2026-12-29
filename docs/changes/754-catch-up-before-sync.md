# #754 Apply the schedule delay before a calendar sync and in the schedule_items tool

Issue: https://github.com/sirloinbh/study-log/issues/754

## Why

Overdue schedule days are pushed to today only by the Schedules page's requests. Two other readers saw the days before that push:

- A Google Calendar sync started from another page leaves out open days before today, so it deleted the event of an overdue day and kept the later events on their old dates.
- The `schedule_items` AI tool showed the overdue day as planned in the past and nothing for today.

## What changed

- `calendar-sync.ts`: `syncNow` runs `catchUp` before it compares the days with the events. It runs only when a calendar is connected.
- `schedule-items.ts`: the query adds each schedule's delay to its open days and filters on the pushed dates. It writes nothing, so "a read never writes" (#270) holds.
- `schedule-rules.md` section 4 names both readers.

## Tests

- `calendar-sync.integration.test.ts`: a sync two days later moves both events of an overdue schedule, keeps their ids and gap, and removes none.
- `schedule-items.integration.test.ts` (new): the overdue day is read on today, later days keep their gap, done days and other schedules stay, the range uses the pushed dates, and no row changes.

Format check, lint, typecheck and the unit tests of both files were run locally. The two integration tests need PostgreSQL, which was not running on this PC (short of memory), so CI runs them.
