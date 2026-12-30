# #778 Keep the Undo message and the sticky headings clear of the app bars

Issue: https://github.com/sirloinbh/study-log/issues/778

## Why

On the phone the Undo message after completing a review lay over the bottom tabs, so a tap could hit the wrong one. The headings of the review groups and of the Algorithms table stuck to the top of the window, behind the app header, so they were hidden while scrolling.

## What changed

- `style.css`: below the desktop width the Undo message sits 1rem above the bottom tabs, with the safe area counted in. The two sticky headings stop below the app header.

## Tests

- `e2e/reviews.spec.ts`: completes a review, checks that the message does not reach into the tabs on the phone, and presses Undo. It runs in CI for the desktop and the phone.

Run locally: lint and types of the changed files and the build passed. The e2e test and the rest of `npm run check` are left to CI because this PC is short of memory.

Real Chrome at 375x812, 390x844 and 1440x900, with the built app and mock API answers: the message ends 15px above the tabs, and both headings stay visible just below the header while scrolling. The Algorithms table has no header row on the phone. No page errors or sideways scroll.
