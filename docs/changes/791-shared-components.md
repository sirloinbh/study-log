# Use the shared components instead of the local fallbacks (#791)

## What changed

Eleven local fallbacks in `frontend/src/ui-local/` are deleted, and the screens use the shared component:

| Deleted                                  | Shared version                        | What people notice                                                                                           |
| ---------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `use-recent-searches`, `recent-searches` | `search-assist/`                      | 8 terms instead of 5, upper and lower case count as one term, one term can be removed                        |
| `streak`                                 | `achievement/streak`                  | "5 days streak" and "Best 9", with a flame; "No streak" at 0                                                 |
| `kpi-card`, `sparkline`                  | `kpi-card/`                           | The details are one line under the trend; the card names are no longer headings                              |
| `filter-chip`                            | `toggle-chips/`                       | Each row is a radio group: one Tab stop, arrow keys move inside it. Pressing the chosen chip still clears it |
| `completed-strikethrough`                | `achievement/completed-text`          | Screen readers hear "Done:" first                                                                            |
| `success-checkmark`                      | `success/success-checkmark`           | Same mark, drawn circle first                                                                                |
| `search-term-highlight`                  | `search-assist/search-term-highlight` | Matches are bold on a yellow tint                                                                            |
| `no-filter-results`                      | `empty-states/`                       | "No problems match these filters", without the hint sentence                                                 |
| `bullet-chart`                           | `chart/goal-chart`                    | Slightly thinner bar in a taller track                                                                       |
| `reduced-motion`                         | `lib/use-reduced-motion`              | Nothing                                                                                                      |

The issue names the shared `search-filter/filter-chip` for the chips. That one shows a filter that is already on, with a remove button; its comment points to `ToggleChips` for choosing filters, so that is what the table uses.

## What stays local

The first line of each file that stays says why. Three wait for sirloinbh/design-system#460:

- `bottom-tab-bar`: the shared one has no count on a tab and no "More" button with fewer than 6 items.
- `unsaved-changes`: the shared one does not ask on in-app links or the Back button.
- `stacked-bar-chart`: it was swapped first, but in the browser at 390px the 30 bars of a month were about 1px wide.

## Verification

Work in progress, paused on 2026-12-30. Open before this can merge:

- Two tests fail: `stats.test.tsx` (the metric card text) and `study-goal.test.tsx` ("4 days" is now "4 days streak").
- With 30 days of data at 390px the Dashboard scrolls 597px sideways with the local stacked chart back in place. It did not with the shared one. Find out whether `main` does the same.

Done so far: `coding-problem-table` (45), `study-log-search` (11), `reviews` (56) and `study-logs` (45) tests pass; type check, lint and build pass. Chrome with made-up API answers at 390x844 and 1440x900: no sideways scroll on Algorithms, Study log and History.
