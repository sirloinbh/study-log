# #774 Let older study logs be edited and deleted from History

Issue: https://github.com/sirloinbh/study-log/issues/774

## Why

Only the latest 20 logs had Edit and Delete. A log found with the History search or the calendar was read-only, so a wrong older record could not be corrected from any screen.

## What changed

- `study-log-item.tsx`: the buttons and the delete question are one part, `StudyLogActions`, used by all three lists.
- `study-history.tsx`: one edit and delete flow for the recent logs, the search results and the picked day of the calendar. The message and the focus after a delete stay in the list it was made from, because the lists are far apart on the page.
- "Load more" adds 20 recent logs at a time, up to 100, the most the API gives at once. After that a line points to the search and the calendar, which reach every log.

## Choices

- "Load more" asks for a longer list instead of adding an offset to the API: the list stays right when a log is deleted, and the search and calendar already reach the rest.

## Tests

- `study-log-search.test.tsx`: edit, cancel, delete and focus in the results; Load more.
- `calendar.test.tsx`: edit and delete a log of the picked day.
- Tests that expected one Edit or Delete button on the page now pick the one in the recent list.

Run locally: every test file that shows the History page, lint on the changed files, the frontend typecheck and the build passed. The rest of `npm run check` is left to CI because this PC is short of memory.

Real Chrome at 390x844 and 1440x900, with the built app and mock API answers: Load more, delete from the search with the message and focus there, and edit from the calendar passed. No page errors or sideways scroll.
