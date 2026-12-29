# #768 Refuse a study log save that would overwrite a newer change

Issue: https://github.com/sirloinbh/study-log/issues/768

## Why

The study log PUT writes every column from the form, and the form holds the copy it was opened with. When the assistant appended to the memo, or another tab saved, while the form was open, pressing Save removed that text with no warning.

## What changed

- A study log now carries `version`, made from `updated_at` in microseconds. There is no migration.
- `PUT /api/study-logs/:id` compares it with the locked row and answers 409, changing nothing, when they differ.
- `append_study_log_memo` moves `updated_at`, so an append counts as a change.
- The form keeps what was typed after a 409, says the log changed elsewhere, and offers "Load the saved study log". That asks first, because it replaces the typed text.

## Choices

- `version` is optional on PUT. A page that was loaded before this deploy sends none, and its save must still work; such a save is not checked.
- The form does not merge the two texts. The question says to copy the typed text first.
- When a save worked but its answer was lost, a second Save also gets the 409. Loading the saved log then shows the saved text.

## Tests

- `study-logs.integration.test.ts`: an older version answers 409 and changes nothing, the current one is saved, a malformed one is a 400.
- `ai-tools-append.integration.test.ts`: an append between the read and the PUT gives 409 and the appended text stays.
- `study-logs-reopen.test.tsx`: the message, the kept text, and loading the saved log.

Run locally: these files, `route-responses.integration`, `study-logs.test.tsx`, lint on the changed files, both typechecks and the frontend build passed. The DB tests ran against a throwaway PostgreSQL 17 with every migration. The rest of `npm run check` is left to CI because this PC is short of memory.
