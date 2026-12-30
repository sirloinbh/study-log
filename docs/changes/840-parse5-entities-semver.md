# Update parse5, entities and semver in the lockfile (#840)

The owner approved these packages and versions on 2026-12-30.

| Package             | From  | To    | Comes in through                                                                       |
| ------------------- | ----- | ----- | -------------------------------------------------------------------------------------- |
| parse5              | 8.0.1 | 8.1.1 | jsdom (tests)                                                                          |
| entities            | 8.1.0 | 9.0.0 | parse5, which needs `^9.0.0` from 8.1 on                                               |
| semver (two copies) | 6.3.1 | 6.3.2 | `@babel/core` and `@babel/helper-compilation-targets`, for `eslint-plugin-react-hooks` |

All are development packages, so the running app does not change. Only these four entries of `package-lock.json` changed: they were set by hand, because `npm update semver` could also move the separate semver 7.8.6. `npm install --ignore-scripts` then left the lockfile as it was.
