# #771 Use the file order for goal rows with a blank order cell

Issue: https://github.com/sirloinbh/study-log/issues/771

## Why

`Number('')` is 0 in JavaScript and passed the range check, so a goal row with a blank order cell, and every row of a sheet without an order column, got position 0 and jumped to the front of the goal list and of the next problems.

## What changed

- `coding-goal-import.ts`: an empty or unreadable order is told apart from 0.
- In a sheet with orders, such a row shares the position of the row before it. The goal list reads equal positions in the order they were added, so the row keeps its place in the file.
- In a sheet without any order, the rows are numbered 1, 2, 3 as they come.

## Choices

- The issue suggested the running number (`items.length + 1`) for a blank cell. With orders 10, 20, blank, 30 that gives 3 and still moves the row to the front, so the position of the row before it is used.

## Limits

- Lists that were imported before keep their positions. Importing the same file again corrects them.
- The problem tables show the shared number twice, and order two such problems by when they entered the log.

## Tests

- `coding-goal-import.test.ts`: blank in the middle, at the start, at the end and after 0, an unreadable order, an empty column and no column.

Run locally: this file and `coding-goals.integration` against a throwaway PostgreSQL 17, lint on the changed files and the backend typecheck passed. The rest of `npm run check` is left to CI because this PC is short of memory.
