# Remove closed issues from the next-steps open list (sirloinbh/study-log#728)

## Purpose

`docs/next-steps/README.md` still listed #577 and seven other issues as open, and asked the user to decide project-standards#1319 for #577. All of them are closed: #577 by PR #720 on 2026-12-17, project-standards#1319 on 2026-12-14.

## Changes

| File                        | Change                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| `docs/next-steps/README.md` | Item 7 says no issue is open and that #577 is done. Row 7 of the by-hand table is removed. |

## Verification

Docs only: `npm run format:check` passes; the full `npm run check` runs in CI.
