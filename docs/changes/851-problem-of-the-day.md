# AI tool: the algorithm problem of the day (#851)

## Purpose

The coding coach in shared-ai (sirloinbh/shared-ai#168, chosen by the owner on 2026-12-30) gives hints for one problem per working day. No tool returned the goal lists, and none of their 500 problems has a target date.

## Changes

| File                                                    | Change                                                                                              |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `backend/src/coding-daily-problem.ts`                   | The rule, and the newest recorded attempt with its notes and the first 8,000 characters of its code |
| `backend/src/ai-tools.ts`                               | The read tool `problem_of_the_day` (optional `date`, default today)                                 |
| `backend/test/coding-daily-problem.test.ts`             | The rule without a database                                                                         |
| `backend/test/coding-daily-problem.integration.test.ts` | The rule and the attempt against PostgreSQL, in a transaction that is rolled back                   |
| `backend/test/ai-tools.integration.test.ts`             | The tool list has nine tools                                                                        |

## Behavior

1. An unsolved problem whose own target date has come goes first, the earliest date first. The target date of the whole list does not count.
2. Otherwise the pick goes one step along the lists per working day, counted from Monday 2026-12-28, and takes the next unsolved problem from there. After the end it starts again.

"The first unsolved problem" was not used: it would return every day until it is solved, and each day would pay for hints on the same problem.

A problem counts as solved when it has an attempt with the result "solved". The tool changes nothing.

## Verification

- `npm run check`
