# #766 Keep memo and code drafts in the problem drawer

Issue: https://github.com/sirloinbh/study-log/issues/766

## Why

Typed memo and code (up to 50,000 characters) was lost without a question when a reload failed, when the drawer closed and when an attempt was added. On a phone the sheet covered the only message line, so a failed save showed nothing.

## What changed

- `coding-problem-memo.tsx`: the draft is kept above the loading states. A failed reload shows its error above the editor. A status set from the table, which adds the problem to the log, no longer takes the draft away either.
- `coding-problem-code.tsx`: a code draft belongs to the attempt it was started on. A new attempt neither drops it nor moves it; the heading then says "Attempt" instead of "Latest attempt". If that attempt is deleted, the text goes to the latest one.
- `coding-problem-table.tsx`: closing the drawer, or opening another problem, asks "Discard your changes?" while the memo or code is unsaved. The unsaved-changes guard also asks on Back, a link or closing the tab. The drawer's contents are keyed by the problem, so a draft never shows on another problem.
- `coding-problems.tsx`: the message of a change made in the drawer shows at the top of the drawer and stays in view while it scrolls. It shows on the page once the drawer is closed.
- `use-report-dirty.ts`: tells the drawer whether an editor holds unsaved text.

## Tests

`coding-problem-table.test.tsx`: a failed save and reload keep the memo and show the alert in the sheet (phone) and the drawer (wide); closing with an unsaved memo or code asks; closing without a change does not; opening another problem asks and does not carry the draft over; a new attempt keeps the code on its attempt; a status that adds the problem keeps the memo; the message of a closed drawer is on the page.

Run locally, one file at a time: that file, `coding-problems`, `ui-local/drawer` and `ui-local/unsaved-changes` tests passed. Format check and lint of the changed files and the frontend typecheck passed. The full `npm run check` is left to CI because this PC is short of memory.

## Limits

- The attempt forms in the drawer (Add attempt, Edit) are outside this issue: their text still goes without a question when the drawer closes.
- No check in a real browser at 390x844 and 1440x900 was run: it needs the dev server and the database, which this PC has no memory for.
