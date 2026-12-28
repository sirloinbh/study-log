# Use the shared upload and CSV helper (#747)

## What changed

- The study log CSV escapes cells with `csvCell` from `backend/src/standard/files.ts`. A memo starting with "- " now gets a leading apostrophe too. The app does not read this CSV back.
- Exercise files, photos for feedback, key sentence files and the coding goal workbook are checked by content with `checkUpload`. The accepted types and size limits are unchanged.
- The stored name of an exercise file is cleaned with `cleanFileName` (no path or header characters, at most 100 characters). Direction override characters are still removed first.

## Tests

`backend/test/export.test.ts` and `backend/test/exercise-files.test.ts`.
