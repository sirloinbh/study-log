# #810 Ask before Cancel drops a typed memo, code or new problem

Issue: https://github.com/sirloinbh/study-log/issues/810

## Why

#766 and #808 made closing the Algorithms drawer ask, but Cancel on the memo and code editors still dropped up to 50,000 typed characters at once. The Add a problem form had no question at all, so a link or Back dropped its text.

## What changed

- `coding-problem-memo.tsx`, `coding-problem-code.tsx`: Cancel asks while the text differs from the saved one. Keep editing goes back to the text; Discard goes to the edit button.
- `coding-problem-form.tsx`: tells the page when an ID, title or link is typed or the first attempt is changed. A changed Site alone does not count.
- `coding-problems.tsx`: one leave question for the whole page, for the form and the drawer together. The drawer had its own; two at once would have asked twice and both kept an entry in the browser history.
- `ui-local/drawer.tsx`: the question now lives outside the drawer, so the drawer no longer treats focus moving into another dialog as a tap outside.

A form without a change still closes at once.

## Tests

- `coding-problem-table.test.tsx`: Cancel on the memo and the code, stay and discard, and no question for unchanged text; leaving with a filled and an emptied Add a problem form; Back asks once while the form and the drawer both hold text.

Run locally: `coding-problem-table`, `coding-problems` and `drawer` tests, lint on the changed files, the frontend typecheck and build passed. The rest of `npm run check` is left to CI because this PC is short of memory.

Real Chrome at 390x844 and 1440x900, with the built app and mock API answers: Cancel asks in both editors, Keep editing keeps the text and focuses it, Back asks once, the drawer stays open after Stay, and Leave follows the link. No page errors or sideways scroll.
