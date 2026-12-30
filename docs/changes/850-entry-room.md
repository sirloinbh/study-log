# 850. Make room in the entry chunk for the shared kit 1.13.0

- The welcome screen and the settings form of the first-run guide moved to `frontend/src/first-run-screens.tsx`. `first-run-guide.tsx` loads that chunk only when the server says that nothing is saved. Nearly every visit has saved settings and does not need it.
- While the chunk loads the app shows, as it already did while the first answer was on its way. If the chunk cannot be loaded, the app stays open and the guide shows on the next visit.

KiB gzip, local production builds:

| Build                             | Entry | Entry limit | Total | Total limit |
| --------------------------------- | ----: | ----------: | ----: | ----------: |
| `main` (ba0fd5d)                  | 178.6 |         180 | 458.1 |         629 |
| This change                       | 177.9 |         180 | 459.2 |         629 |
| This change with the 1.13.0 files | 179.3 |         180 | 461.4 |         629 |

The kit's tab bar replaces the local one after the sync, which makes a little more room.
