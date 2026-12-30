# 853. Use the shared tab bar, leave guard and stacked chart

design-system 1.13.0 has what the three local versions stayed for (sirloinbh/design-system#460), so they are gone from `frontend/src/ui-local/`.

- `mobile-nav.tsx` uses `BottomTabBar` of the kit with `count` and `more.always`. The "More" sheet stays local.
- `unsaved-changes-guard.tsx` is the kit's `useUnsavedChanges` with its dialog and the texts of study-log. `leave-guards.ts` keeps `askToLeave`, so a search result still asks first (#806).
- `finished-chart.tsx` uses `StackedBarChart` of the kit.

What looks different: the tab icons are 16px instead of 20px, the question has no second line, focus starts on "Stay", and the chart shows its totals in the tooltip and has a value axis instead of a number above each bar.

Entry chunk, KiB gzip, with the 1.13.0 files: 179.3 before, 178.9 now, limit 180.
