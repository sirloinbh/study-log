# A blocked solved.ac says what to do, and the lookup falls back to the goal list (#686)

## Purpose

solved.ac answers the live server with a Cloudflare challenge (status 403), so "Fill in from solved.ac" always failed with only "status 403". The user chose option A on #686: fill from the curriculum goal list when the number is there, otherwise say clearly what to do. No new dependency.

## Changes

| File                                                   | Change                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `backend/src/solvedac.ts`                              | A 403 is a `SolvedAcError` with `blocked: true` ("solved.ac is blocking this server (status 403)")                                                                                                                                                                                         |
| `backend/src/coding-solvedac.ts`                       | When blocked, the lookup reads the newest `coding_goal_items` row for that Baekjoon number (title, level or 0, no tags) and answers `source: "goal list"`; with no row it answers 503 "...Enter the title and level by hand". The import says to add problems by hand or from a goal list. |
| `backend/src/coding-responses.ts`, `docs/openapi.json` | The lookup answer has `source` (`solved.ac` or `goal list`)                                                                                                                                                                                                                                |
| `frontend/src/coding-problems.tsx`                     | The notice names the source: "Filled in from goal list: ..."                                                                                                                                                                                                                               |
| `backend/test/solvedac.test.ts`                        | Blocked lookup: goal list hit (level null gives 0, level kept), no hit gives 503 with the hint, blocked import message                                                                                                                                                                     |

## Checks

- eslint, prettier, `npm run typecheck`, `npm run contract:check`, the solvedac unit tests and the coding-problems frontend tests pass. CI runs the rest.
