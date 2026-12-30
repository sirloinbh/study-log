# #776 Keep the links of a memo in place, and make typing a long memo cheaper

Issue: https://github.com/sirloinbh/study-log/issues/776

## Why

`Memo` made its link and image components anew on every render, so React replaced every link. A focused link lost its focus when a list was read again, and links hidden by the cut came back into the tab order. The study log form also parsed the whole memo and wrote the whole draft on every key.

## What changed

- `memo.tsx`: the components and the plugin list are fixed objects, and `Memo` skips a render when its text is the same.
- `study-log-form.tsx`: the preview uses a deferred copy of the memo, so typing goes first.
- `use-stored-draft.ts`: the entry draft is written half a second after the last change, and at once when the page is hidden, closed or left. Saving or emptying the form still clears it at once.

## Tests

- `focus-a11y.test.tsx`: the link elements, their tabindex and the focus stay after a render, also when the memo text changes.
- `use-stored-draft.test.ts`: one write per pause, a write on leaving, clearing, and an edit that leaves the draft alone.
- `study-logs.test.tsx`: the reload test closes the page right after typing.

Run locally: these files and the other tests that show a memo or the form, lint on the changed files, the frontend typecheck and the build passed. The rest of `npm run check` is left to CI because this PC is short of memory.

Real Chrome at 390x844 and 1440x900, with the built app and mock API answers: a memo of 37,000 characters, typing at its end, the preview following, and the entry restored by a reload right after the last key passed. The typing speed before and after was not compared.
