# Glossary page (sirloinbh/study-log#723)

## Purpose

A page to write down terms and notes taken from textbooks, find them again, and link related entries. It uses the glossary API of #722 (contract in `LANES.md`).

## Changes

| File                                                                        | Change                                                                                                                       |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `frontend/src/glossary.ts`                                                  | Types, request body and list path helpers.                                                                                   |
| `frontend/src/glossary-page.tsx`, `glossary-form.tsx`, `glossary-entry.tsx` | The `/glossary` page: Terms and Textbook notes tabs, add/edit form, search, textbook/date/sort filters, delete with confirm. |
| `frontend/src/pages.tsx`, `routes.tsx`                                      | Lazy page and the Glossary menu item.                                                                                        |
| `frontend/src/style.css`                                                    | Layout of the page (appended).                                                                                               |
| `frontend/src/glossary.test.tsx`, `e2e/glossary.spec.ts`                    | Mocked-API tests; a browser test against the real API.                                                                       |

Descriptions are Markdown shown by the shared safe `Markdown` component; fenced code is a code box. A related entry is a button that opens it (switching tab if needed). Search, filter and sort are done by the server.

## Verification

See the PR (full `npm run check`, then a real-browser check at 390x844 and 1440x900 after #722 is merged).
