# The AI assistant finds algorithm problems and exercise attempts (#687)

## Purpose

On 2026-12-06 the live assistant could not add a memo to Baekjoon 1000: it needed the app's problem id and had no tool to find it. Two read-only tools now find the ids the append tools need.

## Changes

| File                                               | Change                                                                                                                                                                                                                                                                                                                               |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `backend/src/ai-tools.ts`                          | `find_coding_problems` (site, exact number, part of the title; returns id, site, number, title, memo) and `find_exercise_attempts` (part of the textbook title, exercise number; returns id, textbook, chapter, exercise number, date, result, note). At most 50 rows, newest first. The two append tool descriptions point to them. |
| `backend/test/ai-tools.integration.test.ts`        | The tool list now has the two read tools                                                                                                                                                                                                                                                                                             |
| `backend/test/ai-tools-append.integration.test.ts` | Find by site and number, find by title, find an attempt by textbook and exercise number, validation                                                                                                                                                                                                                                  |

## Checks

- eslint, prettier, `npm run typecheck`, `npm run contract:check` pass locally. The integration tests need a test database, which this PC does not have; CI runs them.
