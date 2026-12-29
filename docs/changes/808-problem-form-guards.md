# #808 Ask before the attempt and answer forms close with unsaved text

Issue: https://github.com/sirloinbh/study-log/issues/808

## Why

#766 and #767 protected the memo and code drafts, the Glossary and the exercise form. The attempt forms in the Algorithms problem drawer, and a problem's answer, attempt solution and file reading on the Textbooks page, still closed without a question and dropped the text.

## What changed

- `coding-problem-detail.tsx`: closing the drawer, opening another problem or leaving the page asks while Add attempt or Edit has unsaved text. Cancel, and Edit on another attempt, ask too. A failed reload shows its error above the attempts and no longer hides the one being edited.
- `exercises.tsx`: Hide answer, showing another problem's answer, and Cancel ask while the typed answer differs from the saved one. Closing the file reading asks while it holds a review. Picking another section asks for an answer, a solution or a review, because it drops them.
- `exercise-attempts.tsx`: Hide attempts asks while a solution typed for Ask Claude is not sent. Close under Ask Claude only hides the text and keeps it, so it does not ask.
- `exercise-extraction.tsx`: Discard, reading a file again, and changing what the file holds ask while there is a review. An unedited review counts as unsaved, because reading the file again is another paid request.
- `textbooks.tsx`: showing another textbook, following a link, Back and closing the tab ask for all of these.
- `discard-question.tsx`, `use-report-dirty.ts`: a form can report the id of its unsaved field, so Keep editing goes back to the right field when several forms are open.

A form without a change still closes at once.

## Tests

- `coding-problem-table.test.tsx`: stay and leave for the add and the edit form; Cancel and Edit on another attempt; an unchanged or saved form closes at once; a failed reload keeps the edit.
- `exercises.test.tsx`: stay and leave for the answer, the solution and the file reading, on each way out, and the tab-close question before and after.
- `exercise-extraction.test.tsx`: Discard, Read file and changing what the file holds. The test that expected the review to go at once now expects the question.

Run locally: these three files, `exercise-attempts`, `exercise-feedback`, `claude-timeout`, `focus-a11y`, `coding-problems`, `textbooks` and `glossary` passed. Format check, lint and the frontend typecheck and build passed. The rest of `npm run check` is left to CI because this PC is short of memory.

Real Chrome at 390x844 and 1440x900, with the built app and mock API answers (no dev server or database): the add and the edit form in the drawer, the answer, the solution and the file reading each ask; the question fits the screen; Keep editing keeps the text and focuses its field; Discard closes the form; no page errors.

## Limits

- A photo chosen for Ask Claude, without typed text, does not ask: nothing typed is lost.
- The Add a problem form on the Algorithms page never closes by itself, so it is not part of this issue. Leaving that page still drops its text.
- Cancel on the memo and code editors of the drawer (#766) still drops the text at once.
