# Next steps

Last updated: **2026-12-30 (Asia/Seoul)**.

## What to do next

The agent proceeds in this order.

1. Ask whether the items under "What the user does by hand" below are done.
2. What was built on 2026-11-23/24 (the four-lane run) is in [the daily note](../daily/2026-11-23.md). Everything is merged to `main`. The code review fixes, the TanStack Query move, the design changes, exercise practice, study timer and goals, flashcards, export, Claude drafts and feedback, and the coding problem log are all done. Open issues at the time: #250, #221, #249, #288 (deployment and platform), and #354, #367 (calendar sync setup).
   The second run (2026-11-24) is in [its daily note](../daily/2026-11-24.md): Google Calendar sync (#366, #403), reminder email through AWS SES (#365), the exercise review rebuild (#393) and lane 4's screen fixes. Also merged. The #365 merge added a package (`@aws-sdk/client-sesv2`), so every checkout needs `npm ci`. So does the #524 `uuid` override (2026-11-29).
   The sixth phase (2026-11-28) is in [its daily note](../daily/2026-11-28.md): removed the timer, flashcards, keywords and wrong problems, a History page, a Dashboard with Overview, Week and 12 weeks, chapters and sections finished instead of study time, one 2-hour daily goal, and registering a textbook from a Yes24 or Kyobo link. Merges to `main` are deployed by the server's autodeploy.
   On 2026-11-29 the first deployment was checked and closed ([daily note](../daily/2026-11-29.md)): health answers, the five `study-*` timers run, and an exercise file upload, download and delete worked on the live site. #250 and #249 are closed, and no study-log issue is open.
3. The earlier state still holds: the holiday API key (#129) is in AWS SSM (`/sirloinbh/shared/data-go-kr-service-key`); #28 (S3 storage and upload API) and #209 are merged; #30 reads problems and answers from a PDF or photo with Claude ([extraction rules](../decisions/extraction-rules.md)), and a first real call on generated sample pages worked on 2026-11-17 (`docs/changes/30-file-extraction.md`). Real textbook scans and phone photos are not checked yet. Real S3 uploads work on the server (checked on 2026-11-29, #250).
4. Ask the user about "What the user decides" below.
5. The 2026-12-01 three-lane run ([daily note](../daily/2026-12-01.md)) merged #546, #547 and #553 with their issues: the study log pickers, the AI assistant tools (study log memo, exercise attempt note, algorithm problem memo), key sentences in the study log form, and the Algorithms page redesign (difficulty tables, problem memo, code, curriculum import; migrations 044 to 047). Merges to `main` deploy through `deploy/autodeploy.sh`, which runs the migrations. The last deployment was `6c24601` (success, health 200).
6. The 2026-12-05 four-lane run ([daily note](../daily/2026-12-05.md)) merged about 25 PRs (#635 to #678): the Dashboard on the shared KPI cards and charts with a study streak and goal badge, the phone bottom tab bar and More sheet, the study log form with date chips, a sticky save bar and unsaved-text guards, the Reviews page grouped by due date with Undo, History search with marked matches and recent searches, the coding problem table with sort, filter chips and a detail drawer, and `response:` schemas with `expectResponse` checks for the API routes. Missing design-system patterns are local files in `frontend/src/ui-local/` (the list is in the daily note). The last deployed commit was `3ef7079`; newer merges were still deploying. #573 is closed.
7. No issue is open (checked on 2026-12-18). #577 (scope every table and query to the signed-in user) was done by PR #720 on 2026-12-17, after project-standards#1319 and #1350 were closed. #585, #686, #687, #688 and the epics #685, #586 and #578 are closed too. The user steps checked on 2026-12-06 are in [the daily note](../daily/2026-12-06.md). Register new requirements as issues.

8. The 2026-12-17 two-lane run ([daily note](../daily/2026-12-17.md)) built the Glossary (epic #721, #722 and #723, PRs #725 and #724): terms and textbook notes with search, filters and related links, on the new `/glossary` page. Migration 051 adds its tables. The last deployed commit was `4cce0fb` (success, health 200). No other issue is open from this run. Try the Glossary page on the live site.
9. The 2026-12-30 run ([daily note](../daily/2026-12-30.md)) worked through 18 cards of the agent audit (#753), PRs #812 to #829. Draft PR #805 (#769) waits for the owner. Try "Sync now" with the real Google account.

## What the user does by hand

These are steps the agent could not finish because they need administrator approval, a reboot, an account login, or a real server. When a new session starts, the agent asks the user whether the items below are done, before any other work.

| Order | Task                                         | Status                                                                                                                                                                                                                                                                                | What the user does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1     | #369 and #370 real imports                   | Checked on 2026-12-06: the server has neither `SOLVEDAC_HANDLE` nor `LEETCODE_USERNAME`, and solved.ac blocks the server with a Cloudflare challenge (403 on lookup), so the solved.ac lookup and import need #686 first. LeetCode's recent list is believed to be capped at about 20 | Tell the agent your solved.ac handle and LeetCode username (not secrets); the agent sets them on the server and tries the LeetCode import. Choose the way around the solved.ac block on #686                                                                                                                                                                                                                                                                                                                                                                                   |
| 2     | #363 real Claude feedback                    | #362 (retrospective draft) worked on the live site on 2026-12-06. The textbook has no exercise problems or attempts yet, so the feedback on an attempt was not tried                                                                                                                  | Enter one real exercise problem and attempt, then ask for feedback on it (or ask the agent to)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 3     | Real-server screen check (screens with data) | Done on 2026-11-29/30 with Claude in Chrome for every screen at 1440 wide and in a 390x844 frame ([daily note](../daily/2026-11-30.md)). Fixes #535, #536 and #537 are merged and checked on the deployed site. The live database is almost empty, so only empty states were seen     | Add some real data (a textbook with chapters, a schedule, study logs, an exercise attempt), then ask the agent to check the textbook details, the finished chapters and sections checklist, exercise attempts and the filled-in Dashboard                                                                                                                                                                                                                                                                                                                                      |
| 4     | #558 curriculum import                       | The `문제목록` sheet is imported (500 problems). The `추가문제` (201) and `단계별요약` sheets are not; the file is not on the Mac                                                                                                                                                     | On the live site, Algorithms, Goal lists card: import `백준_500문제_커리큘럼_v2.xlsx` with the `추가문제` and `단계별요약` sheets                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 5     | #552 PDF or photo upload                     | One real call on pasted text worked ([record](../changes/552-real-call-record.md)); a PDF or photo was not tried, and there is no sample file on the Mac                                                                                                                              | In the study log form, pick a section and try "Find important sentences" with a real PDF or photo                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 6     | Phase 8 live-site screen checks              | Only unit tests and headless runs with a mocked API were used. Nothing of the 2026-12-05 run was seen in a real browser                                                                                                                                                               | On the live site at 390x844 and 1440x900, check: the Dashboard (KPI cards, shared charts, stacked finished chart, goal card with streak, best streak and badge, one "goal reached" announcement) and the streak above the Study log form; the bottom tab bar, More sheet and study log form (date chips, sticky save bar, draft indicator, leave guard); Reviews (grouping, swipe, Undo, Ctrl+Z); History search (marked matches, recent searches, empty state, query in the address); the Algorithms coding problem table (sort, filter chips, detail drawer or bottom sheet) |

### What the user decides

Nothing right now. What the user decided on 2026-11-28 (drop the old data of removed features, keep the #368 switch) is in [the daily note](../daily/2026-11-28.md). What the user decided on 2026-11-24 and 2026-11-26 is in [the daily note](../daily/2026-11-24.md) and on each issue (SES email, one-way calendar sync, review rebuild, 13px heatmap labels, lanes kept open).

What the user decided on 2026-11-03:

- #165: remember the original date and restore it.
- The criteria for schedule statistics (chapter 7 of `docs/decisions/schedule-rules.md`): keep them as they are.
- Build the schedule name edit screen (#179) and the textbook filter for study time statistics (#180). #179 was merged on 2026-11-04, and #180 is built in PR #184, which also edited this sentence. Do not build a calendar view.

What the user decided on 2026-11-04:

- Prepare the test DB as a Docker container that does not need administrator rights ([#177 comment](https://github.com/sirloinbh/study-log/issues/177#issuecomment-6620502022)). #178 created `study_test` this way on 2026-11-15.

### What the agent does after confirmation

- Remove finished items from this table and record them in the daily log.

## Browser checks

Claude in Chrome works on the Mac (checked on 2026-11-29, #528), so screen changes can be checked in the user's real Chrome with the extension. Before that, they were checked with headless Chrome (the DevTools protocol). Two browsers are linked to the Claude account: "MacBook Air" (macOS, this computer) and "Browser 2" (Windows, the earlier PC). When a browser tool reports that several browsers are connected and none is selected, the agent asks the user, and the user picked MacBook Air on 2026-11-29 (`select_browser`).

## Local environment status

As of 2026-11-15 (#177, #178), both DBs run in the Docker Compose `db` container (PostgreSQL 17, host port 15402). Docker Desktop must be running; if DB integration tests are skipped or cannot connect, start it and run `docker compose up -d db`.

- Lane test DBs (2026-12-01): `study_test_lane1` to `study_test_lane3` (same container and role). The `study_test` role has `CREATEDB`, and `pgpass.conf` has lines for the lane DBs and `localhost:15402:*:study_test`. Run `DATABASE_URL="$TEST_DATABASE_URL" npm run db:migrate -w backend` after a merge that adds a migration.
- App DB `study` (user `study`): the password is in the local `.env` (`POSTGRES_PASSWORD` and `DATABASE_URL`). Migrations 001 to 020 were applied on 2026-11-17 with `npm run db:migrate -w backend`; 021 to 042 (added on 2026-11-23/24 and 2026-11-28) are not recorded as applied here, so run it again before using the new screens locally.
- Test DB `study_test` (owner `study_test`) in the same container. Migrations 001 to 020 were applied; 021 to 042 need the command below. The user environment variable is `TEST_DATABASE_URL=postgres://study_test@localhost:15402/study_test`, and the password is only in `%APPDATA%\postgresql\pgpass.conf`. With it, `npm test` ran 444 backend tests with 0 skipped (2026-11-16).
- To apply a new migration to the test DB (repository root, Git Bash): `DATABASE_URL="$TEST_DATABASE_URL" npm run db:migrate -w backend`. Before you apply it, the integration tests that use its tables fail.
- The native Windows service `postgresql-17` (port 5432) from earlier work is stopped and no longer used.

## Next issue candidates

The rules follow the [study schedule](../decisions/schedule-rules.md), [review interval](../decisions/review-rules.md) and [text extraction](../decisions/extraction-rules.md) documents.

Seen in the 2026-11-29/30 screen check, not registered yet (ask the user first):

- The Level page (#533, #534) uses the shared `Card` with 20px titles, 1088px wide and 24px apart, unlike the other pages (960px, 16px headings, 20px apart). The component is managed centrally (`components/goal-level`), so a change belongs in `sirloinbh/project-standards`.
- Settings, Google Calendar card: the "Connected to …" line sits directly on the Sync now and Disconnect buttons with no space, at both sizes. This was the case before #535.

No other candidates are open besides the user items above. The upload limit (project-standards#589) was raised to 21 MB for `/api/` on 2026-11-17 (PR #233, checked in `docs/changes/234-upload-limit-check.md`).

What can be done without user input: nothing right now. Register new requirements as issues or wait for the user steps above.

The parent issue #5 is closed with #30 (#28, #29, #209 and #30 all done).

## Execution boundary

Deployment, syncing the sub-repositories, and creating AWS resources are done only on separate request. Add the ECR repository of the shared infrastructure to the list in `shared-aws-infrastructure` at the first deployment.
