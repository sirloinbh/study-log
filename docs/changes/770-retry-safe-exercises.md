# #770 Make exercise attempts and bulk exercise saves safe to retry

Issue: https://github.com/sirloinbh/study-log/issues/770

## Why

Recording an attempt and saving the problems read from a file had no request key. When the answer to the first try was lost, pressing the button again stored a second attempt, which moved the review two steps, or stored a chapter's problems twice.

## What changed

- `POST /api/exercises/:id/attempts` and `POST .../exercises/bulk` take the `Idempotency-Key` header of #582. The same key with the same request returns the first answer and adds nothing; with a different request it is a 409. Without the header they work as before.
- `exercise-attempts.tsx` and `exercise-extraction.tsx` send one key per action and keep it only while no answer came.
- A refused bulk save is rolled back with its key, so the same key can be sent again after a fix.

## Tests

- `request-keys.integration.test.ts`: the same key twice creates one attempt and one review step, and one set of problems; a refusal keeps no key.
- `exercise-attempts.test.tsx`, `exercise-extraction.test.tsx`: a retry after a lost answer sends the same key; the next attempt sends a new one.

Run locally: these files, `exercise-attempts` and `exercise-extraction` API tests, lint on the changed files and both typechecks passed. The DB tests ran against a throwaway PostgreSQL 17 with every migration. The rest of `npm run check` is left to CI because this PC is short of memory. No screen looks different, so there was no browser check.
