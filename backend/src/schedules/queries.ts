import type { Pool, PoolClient } from 'pg';

import { firstRow } from '../rows.js';
import type { PlannedItem } from './plan.js';

// The SQL of schedules and their items (#607). Every function takes the pool or the transaction's client
// and only reads or writes rows; the rules live in service.ts, the HTTP in routes.ts.

export type Db = Pick<Pool | PoolClient, 'query'>;

export type ItemState = { date: string; completedOn: string | null };

const summaryColumns = `s.id, s.title, s.start_date AS "startDate", s.end_date AS "endDate",
  s.weekday_minutes AS "weekdayMinutes", s.rest_day_minutes AS "restDayMinutes",
  s.textbook_id AS "textbookId",
  (SELECT t.title FROM textbooks t WHERE t.id = s.textbook_id) AS "textbookTitle",
  COALESCE(sum(i.target_minutes), 0)::int AS "totalMinutes", count(i.id)::int AS "itemCount",
  GREATEST(s.end_date, max(i.item_date)) AS "currentEndDate",
  GREATEST(max(i.item_date) - s.end_date, 0)::int AS "delayDays",
  count(i.id) FILTER (WHERE i.completed_on IS NOT NULL)::int AS "completedCount",
  COALESCE(sum(i.target_minutes) FILTER (WHERE i.completed_on IS NOT NULL), 0)::int
    AS "completedMinutes",
  COALESCE(
    (sum(i.target_minutes) FILTER (WHERE i.completed_on IS NOT NULL) * 100
      / NULLIF(sum(i.target_minutes), 0))::int,
    0
  ) AS "progressPercent"`;
export async function loadSchedule(db: Db, id: number) {
  const { rows } = await db.query(
    `SELECT ${summaryColumns} FROM schedules s
     LEFT JOIN schedule_items i ON i.schedule_id = s.id
     WHERE s.id = $1 GROUP BY s.id`,
    [id],
  );
  if (!rows[0]) return undefined;
  const items = await db.query(
    `SELECT i.id, i.item_date AS date, i.target_minutes AS "targetMinutes",
       i.completed_on AS "completedOn",
       COALESCE(
         json_agg(json_build_object('id', c.id, 'number', c.number, 'title', c.title)
           ORDER BY sc.position) FILTER (WHERE c.id IS NOT NULL),
         '[]'
       ) AS contents
     FROM schedule_items i
     LEFT JOIN schedule_item_contents sc ON sc.schedule_item_id = i.id
     LEFT JOIN textbook_contents c ON c.id = sc.content_id
     WHERE i.schedule_id = $1 GROUP BY i.id ORDER BY i.item_date, i.id`,
    [id],
  );
  return { schedule: rows[0], items: items.rows };
}

export async function listSchedules(db: Db) {
  const { rows } = await db.query(
    `SELECT ${summaryColumns} FROM schedules s
     LEFT JOIN schedule_items i ON i.schedule_id = s.id
     GROUP BY s.id ORDER BY s.start_date DESC, s.id DESC`,
  );
  return rows;
}

export async function textbookExists(db: Db, id: number) {
  const { rowCount } = await db.query('SELECT 1 FROM textbooks WHERE id = $1', [id]);
  return Boolean(rowCount);
}

/** Adding, deleting and reordering chapters take this row's lock (textbook-contents.ts). */
export async function shareLockTextbook(client: Db, id: number) {
  await client.query('SELECT 1 FROM textbooks WHERE id = $1 FOR SHARE', [id]);
}

/** The top-level entries of the textbook's contents, in book order. */
export async function topLevelChapterIds(db: Db, textbookId: number) {
  const { rows } = await db.query<{ id: number }>(
    `SELECT id FROM textbook_contents WHERE textbook_id = $1 AND parent_id IS NULL
     ORDER BY position`,
    [textbookId],
  );
  return rows.map((row) => row.id);
}

export async function insertSchedule(
  client: Db,
  input: {
    title: string;
    startDate: string;
    endDate: string;
    weekdayMinutes: number;
    restDayMinutes: number;
    textbookId: number | null;
  },
) {
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO schedules
       (title, start_date, end_date, weekday_minutes, rest_day_minutes, textbook_id)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [
      input.title,
      input.startDate,
      input.endDate,
      input.weekdayMinutes,
      input.restDayMinutes,
      input.textbookId,
    ],
  );
  return firstRow(rows).id;
}

export async function insertItems(client: Db, scheduleId: number, items: PlannedItem[]) {
  const { rows } = await client.query<{ id: number; date: string }>(
    `INSERT INTO schedule_items (schedule_id, item_date, original_date, target_minutes)
     SELECT $1, day, day, target FROM unnest($2::date[], $3::int[]) AS p(day, target)
     RETURNING id, to_char(item_date, 'YYYY-MM-DD') AS date`,
    [scheduleId, items.map((item) => item.date), items.map((item) => item.targetMinutes)],
  );
  return rows;
}

/** `pairs` are [schedule item id, chapter id, position]. */
export async function insertItemContents(
  client: Db,
  textbookId: number,
  pairs: (number | undefined)[][],
) {
  await client.query(
    `INSERT INTO schedule_item_contents (schedule_item_id, textbook_id, content_id, position)
     SELECT item, $1, content, position
     FROM unnest($2::bigint[], $3::bigint[], $4::int[]) AS p(item, content, position)`,
    [
      textbookId,
      pairs.map((pair) => pair[0]),
      pairs.map((pair) => pair[1]),
      pairs.map((pair) => pair[2]),
    ],
  );
}

export async function renameSchedule(client: Db, id: number, title: string) {
  const { rowCount } = await client.query(
    'UPDATE schedules SET title = $2, updated_at = now() WHERE id = $1',
    [id, title],
  );
  return Boolean(rowCount);
}

/** Deletes the schedule (its items go with it) and answers its title, or `undefined` when it is gone. */
export async function deleteSchedule(client: Db, id: number) {
  const { rows } = await client.query<{ title: string }>(
    'DELETE FROM schedules WHERE id = $1 RETURNING title',
    [id],
  );
  return rows[0];
}
