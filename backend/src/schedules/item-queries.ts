import { firstRow } from '../rows.js';
import type { Db, ItemState } from './queries.js';

// The SQL of one day of a schedule and of the catch-up that moves overdue days (#607).

// Moves a schedule's open days so the earliest is today, when it fell behind (rule section 4). All of them
// by the same days: their gaps stay and none comes forward. The caller holds the schedule's lock,
// so two reads cannot both move it.
export async function moveOverdue(client: Db, scheduleId: number, today: string) {
  await client.query(
    `UPDATE schedule_items i
     SET item_date = i.item_date + ($2::date - e.earliest), updated_at = now()
     FROM (
       SELECT min(item_date) AS earliest FROM schedule_items
       WHERE schedule_id = $1 AND completed_on IS NULL
     ) e
     WHERE i.schedule_id = $1 AND i.completed_on IS NULL AND e.earliest < $2::date`,
    [scheduleId, today],
  );
}

/** The ids of the schedules (or the one) with an open day before `today`, in id order. */
export async function overdueScheduleIds(db: Db, today: string, scheduleId?: number) {
  const { rows } = await db.query<{ id: number }>(
    `SELECT DISTINCT schedule_id AS id FROM schedule_items
     WHERE completed_on IS NULL AND item_date < $1::date
       AND ($2::bigint IS NULL OR schedule_id = $2::bigint)
     ORDER BY id`,
    [today, scheduleId ?? null],
  );
  return rows.map((row) => row.id);
}

/** Locks the schedules in id order, as a change to one day locks its own. */
export async function lockSchedules(client: Db, ids: number[]) {
  const { rowCount } = await client.query(
    'SELECT 1 FROM schedules WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE',
    [ids],
  );
  return Boolean(rowCount);
}

/** Moves the open days of each schedule so its earliest is `today`; read after the locks are held. */
export async function moveOverdueOfSchedules(client: Db, ids: number[], today: string) {
  await client.query(
    `UPDATE schedule_items i
     SET item_date = i.item_date + ($2::date - e.earliest), updated_at = now()
     FROM (
       SELECT schedule_id, min(item_date) AS earliest FROM schedule_items
       WHERE completed_on IS NULL AND schedule_id = ANY($1::bigint[])
       GROUP BY schedule_id
     ) e
     WHERE i.schedule_id = e.schedule_id AND i.completed_on IS NULL AND e.earliest < $2::date`,
    [ids, today],
  );
}

export async function findItem(client: Db, itemId: number, scheduleId: number) {
  const { rows } = await client.query<ItemState>(
    `SELECT item_date AS date, completed_on AS "completedOn" FROM schedule_items
     WHERE id = $1 AND schedule_id = $2`,
    [itemId, scheduleId],
  );
  return rows[0];
}

export async function completeItem(client: Db, id: number, date: string) {
  await client.query(
    `UPDATE schedule_items SET
       item_date = COALESCE(reopened_from, item_date),
       completed_on = COALESCE(reopened_completed_on, $2::date),
       reopened_from = NULL, reopened_completed_on = NULL, updated_at = now()
     WHERE id = $1`,
    [id, date],
  );
}

export async function reopenItem(client: Db, id: number, date: string) {
  await client.query(
    `UPDATE schedule_items SET completed_on = NULL, updated_at = now(),
       reopened_from = CASE WHEN item_date < $2::date THEN item_date END,
       reopened_completed_on = CASE WHEN item_date < $2::date THEN completed_on END,
       item_date = GREATEST(item_date, $2::date)
     WHERE id = $1`,
    [id, date],
  );
}

/** The last open day of the item's schedule once the days from `itemDate` on move to `newDate`. */
export async function lastDayAfterMove(client: Db, id: number, newDate: string, itemDate: string) {
  const { rows } = await client.query<{ last: string }>(
    `SELECT max(item_date) + ($2::date - $3::date) AS last FROM schedule_items
     WHERE schedule_id = (SELECT schedule_id FROM schedule_items WHERE id = $1)
       AND completed_on IS NULL AND item_date >= $3::date`,
    [id, newDate, itemDate],
  );
  return firstRow(rows).last;
}

// A day moved by hand has a new place: completing it keeps it there (#165).
export async function moveItemAndLater(client: Db, id: number, newDate: string, itemDate: string) {
  await client.query(
    `UPDATE schedule_items i SET item_date = i.item_date + ($2::date - $3::date),
       reopened_from = NULL, reopened_completed_on = NULL, updated_at = now()
     WHERE i.schedule_id = (SELECT schedule_id FROM schedule_items WHERE id = $1)
       AND i.completed_on IS NULL AND i.item_date >= $3::date`,
    [id, newDate, itemDate],
  );
}

export async function moveItem(client: Db, id: number, newDate: string) {
  await client.query(
    `UPDATE schedule_items SET item_date = $2, reopened_from = NULL,
       reopened_completed_on = NULL, updated_at = now()
     WHERE id = $1`,
    [id, newDate],
  );
}
