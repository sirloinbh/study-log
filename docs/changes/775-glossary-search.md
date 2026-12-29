# #775 One glossary search per pause, and a list that stays

Issue: https://github.com/sirloinbh/study-log/issues/775

## Why

Every typed letter sent a search and replaced the list with a loading box, so the page jumped and a ten-letter word made ten requests. The API also sent up to 200 full entries at once.

## What changed

- The search waits for a 300 ms pause in the typing.
- The entries of the last search stay on the page until the next answer. The count line is always on the page, so a screen reader hears each new count. A switch of the tab still shows the loading box, because the old entries are of the other kind.
- `GET /api/glossary` returns 50 entries by default instead of 200 and takes an `offset`. "Show more" loads the next page and moves the focus to its first entry.
- A related entry that is past the first page is found by a search for its title, which the search box then shows.

## Tests

- `glossary.test.tsx`: one request for fast typing with the list and count kept, Show more, and a related entry past the first page.
- `glossary.integration.test.ts`: the second page, and a page past the end that keeps the total.

Run locally: these files and `glossary.test.ts`, lint on the changed files, both typechecks and the build passed. The rest of `npm run check` is left to CI because this PC is short of memory.

Real Chrome at 390x844 and 1440x900, with the built app and mock API answers: Show more and its focus, one search with the list kept while it loads, and a related entry past the first page passed. No page errors or sideways scroll.
