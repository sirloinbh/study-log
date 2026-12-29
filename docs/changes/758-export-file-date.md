# #758 Name the full export with the service date

Issue: https://github.com/sirloinbh/study-log/issues/758

## Why

The full JSON export was named with the UTC date. Between 00:00 and 08:59 in Seoul the file carried yesterday's date, while the other three exports had today's.

## What changed

- `export-all.ts`, `export.ts`: the file name uses the service date, like the other exports. `exportedAt` in the file is still the exact moment.

## Tests

- `export.integration.test.ts`: the file name follows the service date, and `exportedAt` is the current time.

Run locally: the export tests against PostgreSQL 17, lint on the changed files and the backend typecheck passed. The rest of `npm run check` is left to CI because this PC is short of memory.
