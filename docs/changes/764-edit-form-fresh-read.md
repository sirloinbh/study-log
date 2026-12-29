# #764 Fill the study log edit form from a fresh read, not the cache

Issue: https://github.com/sirloinbh/study-log/issues/764

## Why

The edit form copied the first data it saw into its fields. After a save, React Query still held the row from before the edit for five minutes, so reopening the log filled the form with the old values, and saving wrote them back over the saved ones.

## What changed

- `study-logs.tsx`: the form is filled only from a read that succeeded since the page opened (`isSuccess` and `isFetchedAfterMount`). `isFetchedAfterMount` alone is not enough: it also turns true when the new read fails, while the old copy is still there.
- `study-logs.tsx`: after a successful save, the server's answer replaces the cached copy of that log.
- `study-logs.tsx`: a log that cannot be read again when it is reopened shows the load error instead of the cached copy. A background refresh that fails while the form is already open does not take the form away.
- `study-log-keys.ts`: `studyLogKey(id)` is the one place that names the cache entry of a single log.

## Tests

`study-logs-reopen.test.tsx` uses the app's own query client, because the shared test `render` sets `gcTime: 0` and hides this bug:

- edit, save and reopen shows the saved values, and saving again keeps them
- a change made elsewhere is in the reopened form
- a reopened log that is gone shows the error, not the cached copy
- a refresh that fails during an edit keeps the typed text

The first three fail on the old code. The refresh after a save only loses the race when it is slower than leaving the page (about 77 ms in the test), so the first test holds that read open to make the case repeatable.

Run locally, one file at a time: the new file and `study-logs`, `study-logs-change`, `study-logs-type`, `focus-a11y`, `busy-spinners` and `app` tests passed. Format check, lint and typecheck passed. The full `npm run check` is left to CI because this PC is short of memory. No browser check was run: no layout changed.

## Limits

- The server still replaces every column with no version check, so two devices editing the same log at the same time still overwrite each other. That is outside this issue.
