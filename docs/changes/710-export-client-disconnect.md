# Stop the full export hanging after a client disconnect (sirloinbh/study-log#710)

## Purpose

When the browser left during a download, `write()` in `backend/src/export-all.ts` could wait for a `drain` or `close` event that had already fired. The request never reached `finally`, so the read-only transaction and its pool connection stayed open.

## Changes

| File                              | Change                                                                                                                                                    |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/src/export-all.ts`       | `write()` returns at once when the response is destroyed or ended, before and after `res.write()`. The batch loop checks `closed` again after each FETCH. |
| `backend/test/export-all.test.ts` | New test: a response that is already closed and whose `write` returns false; `streamExport` must return, ROLLBACK and release.                            |

## Verification

- `tsx --test test/export-all.test.ts` in `backend/`: 4 pass; the new test fails (times out) on the old `export-all.ts`.
- eslint, prettier and the backend typecheck are clean.
