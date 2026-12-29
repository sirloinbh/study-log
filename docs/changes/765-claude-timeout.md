# #765 Give Claude-backed requests a timeout above the server's limit

Issue: https://github.com/sirloinbh/study-log/issues/765

## Why

The server allows a Claude call 240 seconds, but five screens used the 30-second default. A longer answer failed with "The request timed out" on every try, and the browser's disconnect cancelled the paid call.

## What changed

- `claude-timeout.ts`: one shared limit of 270 seconds, just above the server's, so the server's own message arrives first.
- It is used by file extraction, key sentences, attempt feedback, translation, fill-from-link and the retrospective draft, which already waited 270 seconds.
- Translation and fill-from-link call `requestJson` directly, because the centrally managed `useApiMutation` takes no timeout.

## Tests

`claude-timeout.test.tsx` uses fake timers and a server that never answers. Each of the five requests is still open just before 270 seconds, and is cancelled with the timeout message at the limit.

Run locally, one file at a time: the new file and `exercise-extraction`, `exercise-feedback`, `key-sentences`, `textbook-link`, `textbooks`, `retrospectives` and `exercises` tests passed. Format check and lint of the changed files and the frontend typecheck passed. The full `npm run check` is left to CI because this PC is short of memory. No browser check was run: no layout changed.
