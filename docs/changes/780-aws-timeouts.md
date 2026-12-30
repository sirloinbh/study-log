# #780 Give up on S3 and SES calls that never answer

Issue: https://github.com/sirloinbh/study-log/issues/780

## Why

A stalled call to S3 held one of the four upload slots until a restart, and a stalled email held the reminder job.

## What the installed SDK does

Checked with a local server that takes the connection and never answers:

- `@aws-sdk/client-s3` 3.1161.0 has no limit: the call was still waiting after 40 seconds.
- `requestTimeout` alone only logs a warning and goes on waiting. `socketTimeout` ends the call.
- `@aws-sdk/client-sesv2` 3.1176.0 has a limit of 5 minutes without any traffic, for each of its tries (read in its code, not waited for).

## What changed

- `aws-timeout.ts`: 5 seconds to connect, 15 seconds without traffic, and a total limit for each call with its retries: 60 seconds for an upload, 20 seconds for other S3 calls and for an email. The total limit does not cut off a download that is already being read.
- `file-storage.ts`: a call over its limit answers 502 with "File storage did not answer in time. Try again shortly".
- `exercise-files.ts`: when the person closes the tab during an upload, the S3 call stops and the slot is free at once. That is not logged as a storage failure.

An upload that is given up can in rare cases have been stored already. No row points to it, and the sweep of leftover files (#335) removes it.

## Tests

- `aws-timeout.test.ts`: the real clients against a server that never answers. Each S3 call ends, more uploads than slots go through in turn, a closed tab frees its slot, and the reminder job runs again.

Run locally: this file and the file, reminder and sweep tests, lint on the changed files and the backend typecheck passed. The rest of `npm run check` is left to CI because this PC is short of memory. No real AWS call was made.
