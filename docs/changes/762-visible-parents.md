# Check that parent rows are visible before inserting child rows (#762)

## What changed

- Saving a study log checks that the textbook and each contents entry are visible to the user, and locks them, before the row is written. Otherwise the answer is 400.
- Adding one exercise checks the chapter in the same way; saving an answer or an attempt checks the exercise. Otherwise the answer is 404.

Saves of the user's own rows behave as before.

## Tests

- `backend/test/user-scope.integration.test.ts`: each write refuses another user's parent and accepts the user's own (needs `TEST_DATABASE_URL`, runs in CI).
