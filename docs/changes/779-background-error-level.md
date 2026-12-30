# #779 Count background failures in the daily report

Issue: https://github.com/sirloinbh/study-log/issues/779

## Why

The daily report counts log lines with `"level":"error"`, and a deploy keeps only those of the old container. A failed calendar sync, a failed holiday refresh and a lost database connection wrote no level, so the report said `errors=0` while every sync failed.

## What changed

- `log-error.ts`: one small function writes the time, the level, the event and the given fields.
- `calendar-sync.ts`, `holidays.ts` and `pool.ts` use it for the three lines. The other error lines already had a level and are not touched.

## Tests

- The integration tests of the calendar sync, the holidays and the lost connection check the level, and the last one the exact fields.

Run locally: these three files against PostgreSQL 17, lint on the changed files and the backend typecheck passed. The rest of `npm run check` is left to CI because this PC is short of memory.
