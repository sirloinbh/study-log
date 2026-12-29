# #773 Move the new study log's date forward when the day changes

Issue: https://github.com/sirloinbh/study-log/issues/773

## Why

The form read today's date only when the page opened. A tab or an installed app left open overnight kept yesterday, so the next morning's session was saved under the wrong day, and the goal, the streak and the review dates followed it.

## What changed

- `study-logs.tsx`: when the service date changes, a new entry that nobody typed in and that still has the date it was given moves to the new day.
- A picked date stays. An entry with typed text keeps its date, because it may be last night's session; once it is saved or emptied, the next entry is on the new day.
- The message names the date when it is not today, such as "Saved as Done for 2026-10-22".

## Limits

- Picking the date the form already has looks the same as not picking it, so that entry also moves on when nothing else was typed.

## Tests

- `study-logs.test.tsx`: an untouched entry, a picked date, and an entry with typed text saved after midnight.

Run locally: `study-logs` tests, lint on the changed files and the frontend typecheck passed. The rest of `npm run check` is left to CI because this PC is short of memory. No screen looks different, so there was no browser check.
