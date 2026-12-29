# #786 A search result opens its record

Issue: https://github.com/sirloinbh/study-log/issues/786

## Why

Only a study log result opened its record. The other results opened the top of a general page, where the record had to be found again.

## What changed

`GET /api/search` names the record in the address of each result:

| Result         | Address                                           | What the page shows                                           |
| -------------- | ------------------------------------------------- | ------------------------------------------------------------- |
| Study log      | `/?edit=<id>`                                     | Its edit form, as before                                      |
| Textbook       | `/textbooks?book=<id>`                            | The textbook is picked and its details are in view            |
| Content        | `/textbooks?book=<id>&section=<id>`               | Its row is marked and in view; the exercises show the section |
| Exercise       | `/textbooks?book=<id>&section=<id>&exercise=<id>` | The exercise is marked and in view in its section             |
| Retrospective  | `/retrospectives?kind=<kind>&date=<first day>`    | Its period is open                                            |
| Schedule       | `/schedules?schedule=<id>`                        | It is picked and its days are in view                         |
| Coding problem | `/coding?q=<title>`                               | The table is searched for the title and is in view            |

`frontend/src/search-target.ts` holds what the pages share: reading the address, applying it once per navigation, and bringing the record into view once it has loaded. An id that is missing, wrong or deleted selects nothing.

## Choices

- A result picked while its page is already open changes the page in place. The page is not made anew, so text typed in its other forms stays. When the result would drop text typed in the exercises, the page asks first, as it does when another textbook is picked by hand.
- The search dialog still navigates in one place, so the question of #806 can go in front of it. After "Leave" there, the Textbooks page would ask once more about the same exercise text; #806 should skip one of the two.
- The address stays after another record is picked by hand, so a reload shows the searched record again.
- A coding problem is found by its title. Two problems with the same words in their title are both shown.

## Tests

- `content-search.test.ts`, `content-search.integration.test.ts`: the address of every kind, with special characters in a title.
- `search-target.test.tsx` (new): every kind shows its record; a second result on the open page; the question before typed text is dropped; ids that select nothing.
