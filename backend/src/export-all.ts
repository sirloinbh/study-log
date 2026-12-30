import { once } from 'node:events';

import type { Response } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod/v4';

// Full JSON export (#584): every table the user owns in one file. The format is described in
// docs/export-format.md. Bump `exportSchemaVersion` when the shape of the file changes (a new
// table is only an additive change to `tables`, so it does not need a new version).
export const exportSchemaVersion = 1;

// Tables that go in the file, in file order. A table is exported as its rows, every column, as the
// database holds it (`to_jsonb`). The contract test (test/export-all.test.ts) fails when a
// migration adds a table that is in neither this list nor `notExportedTables`.
export const exportedTables = [
  'app_settings',
  'textbooks',
  'textbook_contents',
  'study_logs',
  'study_log_contents',
  'exercises',
  'exercise_answers',
  'exercise_translations',
  'exercise_files',
  'exercise_attempts',
  'exercise_attempt_feedback',
  'exercise_reviews',
  'retrospectives',
  'reviews',
  'schedules',
  'schedule_items',
  'schedule_item_contents',
  'coding_problems',
  'coding_attempts',
  'coding_goal_lists',
  'coding_goal_items',
  'coding_topic_notes',
  'goal_settings',
  'goal_metrics',
  'level_plans',
  'level_results',
  'plan_revisions',
  'sub_goals',
  'goal_links',
  'calendar_events',
  'reminder_sends',
  'glossary_entries',
  'glossary_links',
  'audit_log',
  'user_settings',
] as const;

// Tables that are left out on purpose, with the reason.
export const notExportedTables: Record<string, string> = {
  schema_migrations: 'migration bookkeeping, not study data',
  request_keys: 'idempotency keys of past requests, internal bookkeeping',
  calendar_connection: 'holds the encrypted Google refresh token, a secret',
  holiday_years: 'public holiday cache, fetched again when needed',
  holidays: 'public holiday cache, fetched again when needed',
};

// What a downloaded file must look like: the version, the time, and one array of rows per table.
export const exportFileSchema = z.object({
  schemaVersion: z.literal(exportSchemaVersion),
  exportedAt: z.iso.datetime(),
  tables: z.object(
    Object.fromEntries(
      exportedTables.map((name) => [name, z.array(z.record(z.string(), z.unknown()))]),
    ) as Record<
      (typeof exportedTables)[number],
      z.ZodArray<z.ZodRecord<z.ZodString, z.ZodUnknown>>
    >,
  ),
});

// Tables that still hold the owner's single-owner data (no user_id yet): another user's file has them empty (#1631).
// The other tables are read through the scoped pool, so row-level security keeps each file to its user's rows.
const ownerOnlyExportTables = new Set<string>([
  'app_settings',
  'goal_settings',
  'goal_metrics',
  'level_plans',
  'level_results',
  'plan_revisions',
  'sub_goals',
  'goal_links',
]);

const batchSize = 500;

// Writes one chunk and waits when the socket is full, so a big database is never held in memory.
async function write(res: Response, chunk: string) {
  // A client that already left has fired its close event, and nothing wakes a wait after that.
  if (res.destroyed || res.writableEnded) return;
  if (res.write(chunk)) return;
  if (res.destroyed) return;
  // A client that goes away never drains; wake on close too, so the DB connection is released.
  const stop = new AbortController();
  await Promise.race([
    once(res, 'drain', { signal: stop.signal }),
    once(res, 'close', { signal: stop.signal }),
  ]).finally(() => stop.abort());
}

// Streams the file. All tables are read in one read-only repeatable-read transaction, so the file
// is one consistent snapshot, and each table is read through a cursor in batches. `day` is the service date in the file
// name: the date of `now` in UTC is still yesterday until 09:00 in Seoul (#758).
export async function streamExport(
  pool: Pool,
  res: Response,
  now: Date,
  day: string,
  owner = true,
) {
  const client = await pool.connect();
  let closed = false;
  res.on('close', () => {
    closed = true;
  });
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    res.status(200).set({
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="study-log-all-${day}.json"`,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    });
    await write(
      res,
      `{"schemaVersion":${exportSchemaVersion},"exportedAt":${JSON.stringify(now.toISOString())},"tables":{`,
    );
    for (const [index, table] of exportedTables.entries()) {
      // Names come from the constant list above, never from the request.
      if (!owner && ownerOnlyExportTables.has(table)) {
        await write(res, `${index ? ',' : ''}${JSON.stringify(table)}:[]`);
        continue;
      }
      await client.query(
        `DECLARE export_cursor NO SCROLL CURSOR FOR SELECT to_jsonb(t) AS row FROM "${table}" t`,
      );
      await write(res, `${index ? ',' : ''}${JSON.stringify(table)}:[`);
      let first = true;
      for (;;) {
        if (closed) return;
        const { rows } = await client.query<{ row: unknown }>(
          `FETCH ${batchSize} FROM export_cursor`,
        );
        if (!rows.length) break;
        if (closed) return;
        const text = rows.map((r) => JSON.stringify(r.row)).join(',');
        await write(res, `${first ? '' : ','}${text}`);
        first = false;
      }
      await client.query('CLOSE export_cursor');
      await write(res, ']');
    }
    await write(res, '}}');
    res.end();
  } catch (error) {
    // The status line has gone out when this happens mid-file; cut the connection so the browser
    // sees a failed download instead of a file that looks complete.
    if (res.headersSent) res.destroy();
    else throw error;
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    client.release();
  }
}
