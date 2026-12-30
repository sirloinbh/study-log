# Full export format

`GET /api/export/all.json` (Settings, "Download all data (JSON)") returns every study record in one JSON file (#584). The file is a consistent snapshot: all tables are read in one read-only repeatable-read transaction and streamed in batches, so a large database is never held in memory. The date range of the other exports does not apply.

## Shape

```json
{
  "schemaVersion": 1,
  "exportedAt": "2026-12-03T09:00:00.000Z",
  "tables": {
    "textbooks": [{ "id": 1, "title": "Linear Algebra", "...": "every column" }],
    "study_logs": [],
    "...": []
  }
}
```

- `schemaVersion`: the version of this format. It goes up only when the shape changes (a renamed or removed key, a changed meaning). A new table or a new column is additive and keeps the version.
- `exportedAt`: the time of the snapshot, ISO 8601 in UTC.
- `tables`: one key per table, in the fixed order of `exportedTables` in `backend/src/export-all.ts`; the value is an array of rows. A row is an object with every column, named as in the database (`to_jsonb`): numbers as numbers, dates and timestamps as ISO text, `null` for empty, `jsonb` columns as nested JSON. Rows have no guaranteed order; sort by `id` or by a date when you need one.

The Zod schema `exportFileSchema` (same file) is the machine-readable check: version 1, a time, and an array of objects for every listed table. A test downloads the file from a real database and parses it with that schema.

## Tables

Exported (version 1): `app_settings`, `textbooks`, `textbook_contents`, `study_logs`, `study_log_contents`, `exercises`, `exercise_answers`, `exercise_translations`, `exercise_files`, `exercise_attempts`, `exercise_attempt_feedback`, `exercise_reviews`, `retrospectives`, `reviews`, `schedules`, `schedule_items`, `schedule_item_contents`, `coding_problems`, `coding_attempts`, `coding_goal_lists`, `coding_goal_items`, `coding_topic_notes`, `goal_settings`, `goal_metrics`, `level_plans`, `level_results`, `plan_revisions`, `sub_goals`, `goal_links`, `calendar_events`, `reminder_sends`, `glossary_entries`, `glossary_links`, `audit_log`, `user_settings`.

Left out on purpose (`notExportedTables`):

| Table                       | Why                                                                           |
| --------------------------- | ----------------------------------------------------------------------------- |
| `schema_migrations`         | Migration bookkeeping, not study data                                         |
| `request_keys`              | Idempotency keys of past requests, internal bookkeeping                       |
| `calendar_connection`       | Holds the encrypted Google refresh token, a secret that must not be in a file |
| `holiday_years`, `holidays` | Public holiday cache, fetched again when needed                               |

`exercise_files` holds only the file records (name, type, size, storage key). The uploaded PDFs and photos stay in S3 and are not in the file. Settings says so next to the download (#603); a ZIP of the files is not offered yet.

## Adding a table

`backend/test/export-all.test.ts` reads `database/migrations/` and fails when a migration creates a table that is in neither `exportedTables` nor `notExportedTables` (and when a listed table no migration creates). Add the new table to one of the two lists, with a reason if it is left out, and update the lists above.

## Study logs CSV

`/api/export/study-logs.csv` has `chapter_number` and `chapter` (the log's one linked chapter) and `finished_chapters`, every chapter or section the log finished, as `number title` joined with `; ` in textbook order (#602).

`/api/export/exercises.md` lists the chapters of a textbook in textbook order too (#784).
