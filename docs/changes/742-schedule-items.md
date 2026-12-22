# #742 The `schedule_items` tool for the personal assistant

project-standards#1722 (parent project-standards#1712). Contract: project-standards `docs/ai-tools.md`, "The `schedule_items` tool".

| File                                        | Change                                                                                                                                                                                                              |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/src/schedule-items.ts`             | `scheduleRange` (two dates, in order, at most 62 days), `toScheduleItems` (pure mapping, date order, titles cut to 60 characters, at most 200 items) and `scheduleItems` (three indexed queries, one after another) |
| `backend/src/ai-tools.ts`                   | Registers the read-only `schedule_items` tool                                                                                                                                                                       |
| `backend/test/schedule-items.test.ts`       | Mapping, order, cuts, and the range rules                                                                                                                                                                           |
| `backend/test/ai-tools.integration.test.ts` | The tool list includes `schedule_items`                                                                                                                                                                             |

## What is returned

| Source                       | `id`                            | `title`                                                  | `minutes`  | `status`              | `path`       |
| ---------------------------- | ------------------------------- | -------------------------------------------------------- | ---------- | --------------------- | ------------ |
| Schedule days                | `schedule-item-<id>`            | The schedule title                                       | The target | `done` when completed | `/schedules` |
| Review rounds                | `review-<id>`                   | `Review <n>/5: <chapter or textbook>`                    | `null`     | `done` when completed | `/reviews`   |
| Exercise reviews (open only) | `exercise-review-<exercise id>` | `Exercise review <n>/4: <textbook>, <chapter> #<number>` | `null`     | `planned`             | `/reviews`   |

Every item is `kind: 'study'`, `fixed: false`, with a date as `start`. The titles are the same as in the Google Calendar sync (#366): names only, never memos, answers or exercise bodies.

## Checks

- `npm test -w backend`: 320 pass, 0 fail (the DB integration tests run in CI)
- `npm run lint`, `npm run typecheck -w backend`, Prettier on `backend`
