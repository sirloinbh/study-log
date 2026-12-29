# #777 Give each page its own browser title

Issue: https://github.com/sirloinbh/study-log/issues/777

## Why

Every page was called "Study Log" in the tab, the history and bookmarks, and a screen reader heard the same title everywhere (WCAG 2.4.2).

## What changed

- `app.tsx`: each route renders `<title>` with its heading from the route table, such as "Reviews - Study Log". React moves it into the head. The Level page, which draws its own header, has one too.

## Tests

- `app.test.tsx`: the title follows the main menu, with Level included.

Run locally: this file, lint on the changed files, the frontend typecheck and the build passed. The rest of `npm run check` is left to CI because this PC is short of memory.

Real Chrome with the built app: the tab title changes from page to page and after Back, next to the fixed title in `index.html`.
