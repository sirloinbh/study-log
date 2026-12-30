# #769 Count finished chapters in textbook progress from the checklist

Issue: https://github.com/sirloinbh/study-log/issues/769

## Why

Since #480 a study log finishes only the chapters and sections ticked in its checklist. The textbook bar still counted the chapter a log was linked to, so it could show "0 / 10 chapters" while the dashboard cards counted 3 finished, or the reverse.

## What changed

- `stats.ts`: `completedChapters` of `/api/stats/textbooks` counts the top-level entries ticked in a done log dated today or earlier, as `/api/stats/finished-contents` does.
- `schedule-rules.md` section 7: a finished section does not complete its chapter, and a linked entry does not count by itself. The owner decided this on 2026-12-30 ("No, only when the chapter is ticked"); it replaces the rule of 2026-11-03.

A book that has sections shows its sections on the bar, so the section rule changes no number on screen there. Logs from before #480 keep counting: migration 042 copied their linked entry into the checklist.

## Tests

`textbook-stats.integration.test.ts`: chapters ticked without a linked entry count, a linked entry without a tick and a finished section do not, and `/api/stats/textbooks` and `finished-contents` agree each time.

The integration test passes on PostgreSQL 17, and the format check, lint and backend typecheck pass.
