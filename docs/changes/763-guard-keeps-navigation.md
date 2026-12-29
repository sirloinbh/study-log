# #763 Stop the unsaved-changes guard from undoing a navigation

Issue: https://github.com/sirloinbh/study-log/issues/763

## Why

While a form has unsaved text, the guard keeps one extra history entry (a sentinel) on top of the page. When the form went away it always called `history.back()` to remove that entry. After saving or discarding a changed edit, the page had already moved to History, so going back undid that and landed on the edit form again. The Study log menu link was also not guarded during an edit, because `/` and `/?edit=7` have the same path.

## What changed

- `ui-local/unsaved-changes.tsx`: the cleanup goes back only when the sentinel is still the top entry.
- `ui-local/unsaved-changes.tsx`: a link counts as "the same page" only when its path and its search part match. Pure hash links are still ignored.
- `ui-local/unsaved-changes.tsx`: a hash link such as the skip link no longer opens the dialog. The browser reports it with the same event as Back, so the guard took it for one (found while writing the tests). Its entry now becomes the sentinel; after a hash link, Back needs one more press.
- `ui-local/unsaved-changes.tsx`: a sentinel left in the history by a navigation is turned into an ordinary entry when a form on it becomes dirty. Otherwise the next press of Back would not have asked, and a second press would have left without a question.
- `ui-local/unsaved-sentinel.ts`: `onSentinel()` tells whether the sentinel is the top entry.
- `study-log-pages.tsx`: ending a changed edit replaces the sentinel with History instead of adding an entry, so Back does not stop at the edit page twice.

## Decision: pages opened from the search dialog

The search dialog navigates by code, which the guard's click listener cannot see. The dialog is a managed component, so this repo does not change it. sirloinbh/design-system#404 asks for a `guardNavigation` prop on `SearchDialog` and `AppShell`. Until it is delivered, choosing a search result during an edit still drops the typed text without a question. The chosen page now stays open instead of being undone.

## Tests

- `app.test.tsx`: change the memo then save, change then Cancel and Discard (both end on `/history` and stay), the Study log menu link asks (Stay and Leave), and a page opened from the search stays open.
- `ui-local/unsaved-changes.test.tsx`: a link with another search part asks; a hash link does not and Back still does; Back asks on a page reached through a left-over sentinel.

All seven new tests fail on the old code. jsdom drops a pending `back()` when the page replaces its entry, which hides the bug after a save, so that test also checks that the guard does not call `back()`.

Run locally, one file at a time: the two files above and `textbooks`, `textbook-contents`, `retrospectives`, `study-logs-change` and `study-logs` passed. Format check, lint and typecheck passed. The full `npm run check` is left to CI because this PC is short of memory. No check in a real browser was run; the history behavior was checked in jsdom only.
