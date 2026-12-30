# #806 A search result asks before it drops typed text

Issue: https://github.com/sirloinbh/study-log/issues/806

## Why

The unsaved-changes guard catches menu links and Back, but the search dialog navigates by code. Choosing a search result during a changed edit dropped the typed text without a question (left open by #763).

## What changed

- `app.tsx` passes `askToLeave` to `AppShell` as `guardNavigation` (design-system 1.12.0, sirloinbh/design-system#404).
- `ui-local/unsaved-sentinel.ts` keeps a list of the guards whose form has unsaved changes. The app shell sits above the forms, so it finds the guard there. With no such form, the result opens at once.
- `ui-local/unsaved-changes.tsx` adds itself to that list while the form has unsaved changes, and shows the same "Leave without saving?" question.

This covers every page that uses the guard: Study log, Algorithms, Glossary, Retrospectives and Textbooks.

## Tests

- `app.test.tsx`: staying keeps the text, the page and the guard; leaving opens the result and it stays open; the next result then opens without a question.
- Entry chunk: 178.5 KiB before (CI of #847), 178.6 after, limit 180.
- Headless Chrome with a faked API, at 1440×900 and 390×844: the question opens, Stay keeps the text and puts focus back in it, Back still asks, Leave opens the result.
- `search.test.tsx`: waits for the page change, because the result now opens once the search dialog has closed.
