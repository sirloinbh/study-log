# #783, #784 Home summary counts like the app, and exports follow the textbook

Issues: https://github.com/sirloinbh/study-log/issues/783, https://github.com/sirloinbh/study-log/issues/784

## #783 The home summary

`today_summary` counted finished sessions only, so a day with a session in progress or stopped said "Nothing recorded today" while the goal card and the streak counted it. It now uses the shared rule in `stats.ts`: every status but planned. The headline says "2 study sessions recorded" instead of "done", because not all of them are finished.

## #784 Chapter order in exports

`finished_chapters` in the CSV and the headings in `exercises.md` were ordered by id, which is the order the chapters were added in. `docs/export-format.md` promises textbook order. Both queries now order by the path of positions from the top level down, so a chapter comes before its sections and one added late stands where it was moved to.

## Tests

- `today-summary.integration.test.ts` (new): planned, in-progress, stopped and done sessions; the minutes equal the ones of `/api/stats/goal`.
- `export.integration.test.ts`: a chapter added later stands first, and a section added last stands under its chapter, in both exports.

Run locally: the two files above, `today-summary.test.ts` and `ai-tools.integration.test.ts` against PostgreSQL 17 (7 passed, none skipped), the backend typecheck, and lint on the changed files. The rest of `npm run check` is left to CI because this PC is short of memory.
