# Use the shared components instead of the local fallbacks (#791)

## What changed

Twelve local fallbacks in `frontend/src/ui-local/` are deleted, and the screens use the shared component:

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
- `stacked-bar-chart`: it was swapped first, but in the browser at 390px the 30 bars of a month were about 1px wide. The local one had its own fault there: 30 days made the Dashboard scroll 597px sideways, and every date was cut off. It now shrinks with the page and labels every fourth day.

## Verification

- Tests of the changed screens and of `ui-local`, type check, lint and build pass. CI runs the full `npm run check`.
- Chrome with made-up API answers at 390x844 and 1440x900: no sideways scroll on Algorithms, Dashboard (30 days of data), Study log and History. A chip turns on, goes into the address and clears again.
- Not checked: a screen reader, and dark mode.
