# #722 Glossary API

- Issue: [#722](https://github.com/sirloinbh/study-log/issues/722) (epic #721)
- Branch: `feat/722-glossary-api`

## Problem

The glossary page (#723) needs a backend to record terms and textbook notes, search them, and link related entries.

## Changes

- `database/migrations/051_glossary.sql`: `glossary_entries` and `glossary_links` (a link is stored once per pair, smaller id first, so it reads both ways). Both tables have `user_id` and a forced row-level security policy. Deleting a textbook keeps its notes (`ON DELETE SET NULL`); deleting an entry removes its links.
- `backend/src/glossary.ts`, `glossary-responses.ts`: `GET /api/glossary` (every word of `q` in title, description or location, ignoring case; `kind`, `textbookId`, `from`, `to`, `sort`, `limit`), `GET /api/glossary/options`, `GET/POST/PUT/DELETE /api/glossary/:id`. A term with a textbook or location, a missing textbook or related entry, and an entry related to itself are 400s. Writes run in one transaction and are audited.
- `app.ts`, `openapi.ts`, `docs/openapi.json`: routes registered and described; `glossary_entries` is counted in the account-center summary.
- `export-all.ts`, `docs/export-format.md`: both tables are in the full JSON export.
- Tests: `glossary.test.ts` (validation, no DB), `glossary.integration.test.ts` (CRUD, search, filters, sort, links both ways, textbook delete keeps the note, entry delete keeps related entries), `user-scope.integration.test.ts` (another user neither sees, links, deletes nor exports my entries).

## Verification

| Command         | Environment                                         | Result                                                 |
| --------------- | --------------------------------------------------- | ------------------------------------------------------ |
| `npm run check` | local Docker PostgreSQL 17, `TEST_DATABASE_URL` set | exit 0; backend tests 508, pass 508, fail 0, skipped 0 |

Notes for a local run: the lane test DB role needs BYPASSRLS and CREATEROLE like CI's superuser, and a stale DB needs `PGOPTIONS="-c app.owner_id=local"` when migrating (migration 049).

## Limits and follow-up

- The page is #723. Related links have no ordering other than title.
