# #785, #787, #788 Fresh figures after a save, rated rows on a phone, and memo images

Issues: https://github.com/sirloinbh/study-log/issues/785, https://github.com/sirloinbh/study-log/issues/787, https://github.com/sirloinbh/study-log/issues/788

Three small screen fixes in one pull request.

## #785 Fresh figures after a save

Answers stay fresh for 30 seconds, and two gaps let an old one show in that time.

- The contents of a textbook had two query keys. `textbook-keys.ts` now gives the one key and address that the Textbooks page, the study log form, the schedule form and the exercises use, so a new chapter is in the form at once.
- Saving or deleting a study log also refreshes every `/api/stats/` answer and the summary of a retrospective period.

## #787 Rated Algorithms rows on a phone

Measured in real Chrome with the built app: a rated row with a link and saved code made the page 25px too wide at 360px and 10px at 375px. At 390px the page fit, but the row was up to 36px wider than its card. The mark buttons now have their own line, with the day of the last attempt beside them. At 360, 375, 390 and 430px nothing is too wide any more; a row is 141px high instead of 133px. The table on a wide screen is unchanged.

## #788 Memo images the page may not load

The deployed page loads images only from its own address and two avatar hosts (`img-src` in `frontend/nginx.conf`). Any other image in a memo is now a link with its alt text, or its address when it has none. An image inside a link shows as its text. The policy itself stays as it is.

## Tests

- `study-log-refresh.test.tsx` (new, with the app's own 30-second cache): the figures are asked for again after a log changes and not without a change; a chapter added on Textbooks is in the study log form.
- `markdown.test.tsx`: blocked images, allowed images, no alt text, and an image inside a link.
- `e2e/coding-table.spec.ts`: a row with the longest tier name, a link and code at 360 and 375px, for the page and the row itself.

Run locally: `study-log-refresh`, `markdown`, `textbook-contents`, `textbook-contents-ontree`, `study-logs`, `schedules` and `exercises` tests (173 passed), the frontend and e2e typechecks, lint on the changed files and the frontend build. The e2e test itself and the rest of `npm run check` are left to CI because this PC is short of memory. The widths were measured with mock API answers at 360, 375, 390, 430 and 1440px.
