# Bind the Google sign-in state to its user and tighten the owner rule (#757, #761)

## What changed

- The signature of the Google Calendar sign-in `state` also covers the user who started it, so the callback accepts it for that user only.
- The owner-only paths are compared without regard to letter case, the way Express matches routes.
- The AI tool routes now take the same access rule as `/api`: while the database role skips row-level security, a tool call signed for anyone but the owner is refused with 403, for read and write tools. When the role is isolated, a call runs as its own user and is no longer marked as the owner's.

## Tests

- `backend/test/calendar-sync.test.ts`: a state made for one user is refused for another.
- `backend/test/user-scope.test.ts`: tool calls for another user, and owner-only paths in several letter cases.
- `backend/test/user-scope.integration.test.ts`: the same paths through the real router (needs `TEST_DATABASE_URL`, runs in CI).

## Notes

A Google sign-in that is open during the deploy must be started again, because its old state no longer matches (a state lives ten minutes).
