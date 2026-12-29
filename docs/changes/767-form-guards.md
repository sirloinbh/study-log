# #767 Guard unsaved text in the Glossary and exercise forms

Issue: https://github.com/sirloinbh/study-log/issues/767

## Why

The Glossary and exercise forms dropped typed text at once on a tab switch, Edit or Cancel. In the Glossary, a related link to the other kind switched the tab but kept the edit open, so saving stored a textbook note as a term and erased its textbook and page.

## What changed

- `glossary-page.tsx`: the entry being edited keeps its own kind, and saving sends that kind, not the tab's. A related link to the other kind now ends the edit, as a tab switch does.
- `glossary-page.tsx`, `exercises.tsx`: a tab switch, a related link to the other kind, Edit on another entry, Add problem and Cancel or Close ask "Discard your changes?" while the form has unsaved text. An unchanged form is replaced at once.
- `textbooks.tsx`: showing another textbook asks while a problem is unsaved, because it drops the exercises card. Saving the textbook form does not switch the textbook in that case.
- The unsaved-changes guard (Back, links, closing the tab) is mounted in the Glossary. On the Textbooks page the one guard that was there now also covers the exercise form, so two guards never ask at the same time.
- `discard-question.tsx`: the shared question. Keep editing goes back to the form, and Discard goes to what was asked for.
- `glossary-page.tsx`: a related entry on the other tab now takes focus once it has loaded. Before, the wait was given up before the list arrived. An entry the loaded list leaves out is tried once, so it cannot take focus later (found in review round 1).

Picking another section still hides an open exercise form and brings it back, as before, so it does not ask.

## Tests

- `glossary.test.tsx`: a related link during a changed edit asks, and saving keeps the kind; following it ends the edit, focuses the entry and a later save adds a new entry; tab switch, Edit and Cancel ask; leaving the page asks only with unsaved text.
- `exercises.test.tsx`: Edit on another problem, Add problem and Close ask; an unchanged form is replaced at once; showing another textbook asks.

Run locally: `glossary`, `exercises`, `textbooks`, `screens` and `focus-a11y` tests passed. Format check and lint of the changed files and the frontend typecheck passed. The full `npm run check` is left to CI because this PC is short of memory.

## Limits

- The answer field, the attempt form and the file-reading review of a problem are outside this issue: their text still goes without a question.
- No check in a real browser at 390x844 and 1440x900 was run: it needs the dev server and the database, which this PC has no memory for.
