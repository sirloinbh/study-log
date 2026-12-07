# #702 Turn on search highlight and recent searches

## Why

design-system 1.6.0 added `searchHighlight` and `searchRecentKey` to AppShell (sirloinbh/project-standards#1486). They reached study-log with the 1.7.0 sync (#701).

## Changes

| File                           | Change                                                                            |
| ------------------------------ | --------------------------------------------------------------------------------- |
| `frontend/src/app.tsx`         | `searchHighlight` and `searchRecentKey="study-log:search"` on AppShell            |
| `frontend/src/search.test.tsx` | A test that the query words are marked and an opened search is kept under the key |

## Verification

See the PR.
