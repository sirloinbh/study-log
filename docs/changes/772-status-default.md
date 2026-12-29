# #772 Stop finished sessions from being saved as Planned by default

Issue: https://github.com/sirloinbh/study-log/issues/772

## Why

A new study log started as Planned and went back to Planned after each save. Planned logs count nowhere, so a finished session was silently left out of the goal, the streak, the finished chapters and the reviews.

## The rule

Until Status is changed by hand, a new log is **Planned while its end is still ahead** and **Done otherwise**.

- The end is the date and end time in Asia/Seoul; a session that crosses midnight ends the next day.
- Without an end time yet, only the date counts: a future date is Planned, today or earlier is Done.
- The status is worked out again when Save is pressed.
- A status chosen by hand stays, also after a reload. The next new entry follows the rule again.
- An edit keeps the saved status until it is changed.

## What changed

- `study-logs-data.ts`: `hasEnded`, `statusFor` and `plannedConflicts`.
- `study-logs.tsx`: the form follows the rule, and the message says the saved status, such as "Saved as Done".
- `study-log-form.tsx`: a line above Save warns when a Planned log has an end time in the past, finished chapters or an understanding score. It does not stop the save.
- The API is unchanged: its own default stays Planned.

## Choices

- Chose to derive the status over a fixed Done, because future plans are entered in the same form.
- An entry stored in the browser before this change follows the rule too: whether its status was chosen by hand is not known.

## Tests

- `study-logs.test.tsx`: Done for a past session, Planned for a later time, a later date and a session that ends after midnight, a status chosen by hand, the warning, and the next entry.

Run locally: `study-logs`, `screens`, `study-logs-reopen`, `study-logs-now`, `study-logs-type` and `study-logs-key-sentences` tests, lint on the changed files, the frontend typecheck and the build passed. The rest of `npm run check` is left to CI because this PC is short of memory.

Real Chrome at 390x844 and 1440x900, with the built app and mock API answers: a past session is Done, Planned shows the warning, and the message names the status.
