import type { Pool, PoolClient } from 'pg';

import type { GoalItem } from '../coding-goal-import.js';
import { firstRow } from '../rows.js';

export type Db = Pick<Pool | PoolClient, 'query'>;

// An item of a list as it is stored, for comparing with the file.
export type Stored = {
  site: string;
  problemKey: string;
  title: string;
  group: string;
  topic: string;
  level: number | null;
  targetDate: string | null;
  whenToSolve: string;
  position: number;
};

// An item with the state of its problem: its attempts and the latest solved one.
export type GoalItemRow = {
  id: number;
  listId: number;
  site: string;
  problemKey: string;
  title: string;
  group: string;
  topic: string;
  level: number | null;
  targetDate: string | null;
  dueDate: string | null;
  position: number;
  problemId: number | null;
  attemptCount: number;
  solvedDate: string | null;
};

export type ListRow = { id: number; name: string; targetDate: string | null };

// The item fields as parallel arrays, for the unnest() inserts and updates.
const columns = (items: GoalItem[]) => [
  items.map((i) => i.site),
  items.map((i) => i.problemKey),
  items.map((i) => i.title),
  items.map((i) => i.group),
  items.map((i) => i.topic),
  items.map((i) => i.level),
  items.map((i) => i.targetDate),
  items.map((i) => i.position),
  items.map((i) => i.whenToSolve),
];

export async function findListId(db: Db, name: string) {
  const list = await db.query<{ id: number }>(`SELECT id FROM coding_goal_lists WHERE name = $1`, [
    name,
  ]);
  return list.rows[0]?.id;
}

export async function storedItems(db: Db, listId: number) {
  const { rows } = await db.query<Stored>(
    `SELECT site, problem_key AS "problemKey", title, group_name AS "group", topic, level,
            to_char(target_date, 'YYYY-MM-DD') AS "targetDate",
            when_to_solve AS "whenToSolve", position
     FROM coding_goal_items WHERE list_id = $1`,
    [listId],
  );
  return rows;
}

// How many of the problems already have a row in the problem log.
export async function countLogged(db: Db, items: GoalItem[]) {
  const logged = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM coding_problems p
     WHERE (p.site, p.problem_key) IN (
       SELECT * FROM unnest($1::text[], $2::text[]))`,
    [items.map((i) => i.site), items.map((i) => i.problemKey)],
  );
  return firstRow(logged.rows).count;
}

// Two imports of the same list wait for each other, so a repeat sees the first one's items.
export const lockImport = (db: Db) =>
  db.query(`SELECT pg_advisory_xact_lock(hashtext('coding_goal_import'))`);

export async function insertList(db: Db, name: string, targetDate: string | null) {
  const created = await db.query<{ id: number }>(
    `INSERT INTO coding_goal_lists (name, target_date) VALUES ($1, $2) RETURNING id`,
    [name, targetDate],
  );
  return firstRow(created.rows).id;
}

export const setListTarget = (db: Db, listId: number, targetDate: string) =>
  db.query(
    `UPDATE coding_goal_lists SET target_date = $2, updated_at = now()
     WHERE id = $1 AND target_date IS DISTINCT FROM $2::date`,
    [listId, targetDate],
  );

export const insertItems = (db: Db, listId: number, items: GoalItem[]) =>
  db.query(
    `INSERT INTO coding_goal_items
       (list_id, site, problem_key, title, group_name, topic, level, target_date, position,
        when_to_solve)
     SELECT $1, * FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[],
       $7::smallint[], $8::date[], $9::int[], $10::text[])`,
    [listId, ...columns(items)],
  );

export const updateItems = (db: Db, listId: number, items: GoalItem[]) =>
  db.query(
    `UPDATE coding_goal_items i SET title = u.title, group_name = u.group_name, topic = u.topic,
       level = u.level, target_date = COALESCE(u.target_date, i.target_date),
       position = u.position, when_to_solve = u.when_to_solve, updated_at = now()
     FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[],
       $7::smallint[], $8::date[], $9::int[], $10::text[])
       AS u(site, problem_key, title, group_name, topic, level, target_date, position,
         when_to_solve)
     WHERE i.list_id = $1 AND i.site = u.site AND i.problem_key = u.problem_key`,
    [listId, ...columns(items)],
  );

// Rows for problems the log does not have yet; returns how many were added.
export async function insertProblems(
  db: Db,
  items: GoalItem[],
  urlOf: (site: GoalItem['site'], key: string) => string | null,
) {
  const added = await db.query(
    `INSERT INTO coding_problems (site, problem_key, title, url, level)
     SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::smallint[])
     ON CONFLICT ON CONSTRAINT coding_problems_site_key_key DO NOTHING`,
    [
      items.map((i) => i.site),
      items.map((i) => i.problemKey),
      items.map((i) => i.title),
      items.map((i) => urlOf(i.site, i.problemKey)),
      items.map((i) => (i.site === 'baekjoon' ? i.level : null)),
    ],
  );
  return added.rowCount ?? 0;
}

// The sheet's own progress as attempts; an attempt already logged for the day and result is skipped.
export async function insertAttempts(db: Db, items: GoalItem[]) {
  const attempts = await db.query(
    `INSERT INTO coding_attempts (problem_id, attempt_date, result, notes)
     SELECT p.id, a.day, a.result, a.notes
     FROM unnest($1::text[], $2::text[], $3::date[], $4::text[], $5::text[])
       AS a(site, key, day, result, notes)
     JOIN coding_problems p ON p.site = a.site AND p.problem_key = a.key
     WHERE NOT EXISTS (
       SELECT 1 FROM coding_attempts x
       WHERE x.problem_id = p.id AND x.attempt_date = a.day AND x.result = a.result)`,
    [
      items.map((i) => i.site),
      items.map((i) => i.problemKey),
      items.map((i) => i.attempt!.date),
      items.map((i) => i.attempt!.result),
      items.map((i) => i.attempt!.notes),
    ],
  );
  return attempts.rowCount ?? 0;
}

// Only where the problem has no memo yet.
export const setMemos = (db: Db, items: GoalItem[]) =>
  db.query(
    `UPDATE coding_problems p SET memo = n.note, updated_at = now()
     FROM unnest($1::text[], $2::text[], $3::text[]) AS n(site, key, note)
     WHERE p.site = n.site AND p.problem_key = n.key AND p.memo = ''`,
    [items.map((i) => i.site), items.map((i) => i.problemKey), items.map((i) => i.note)],
  );

// The notes of the stage summary sheet; sending the file again updates them in place.
export const upsertTopicNotes = (
  db: Db,
  notes: { group: string; topic: string; learnFirst: string; position: number }[],
) =>
  db.query(
    `INSERT INTO coding_topic_notes (group_name, topic, learn_first, position)
     SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::int[])
     ON CONFLICT ON CONSTRAINT coding_topic_notes_group_topic_key DO UPDATE
       SET learn_first = EXCLUDED.learn_first, position = EXCLUDED.position, updated_at = now()`,
    [
      notes.map((n) => n.group),
      notes.map((n) => n.topic),
      notes.map((n) => n.learnFirst),
      notes.map((n) => n.position),
    ],
  );

export async function loadItems(db: Db, listId?: number): Promise<GoalItemRow[]> {
  const { rows } = await db.query<GoalItemRow>(
    `SELECT i.id, i.list_id AS "listId", i.site, i.problem_key AS "problemKey", i.title,
            i.group_name AS "group", i.topic, i.level, i.position, p.id AS "problemId",
            to_char(i.target_date, 'YYYY-MM-DD') AS "targetDate",
            to_char(COALESCE(i.target_date, l.target_date), 'YYYY-MM-DD') AS "dueDate",
            COALESCE(s.attempts, 0)::int AS "attemptCount",
            to_char(s.solved_date, 'YYYY-MM-DD') AS "solvedDate"
     FROM coding_goal_items i
     JOIN coding_goal_lists l ON l.id = i.list_id
     LEFT JOIN coding_problems p ON p.site = i.site AND p.problem_key = i.problem_key
     LEFT JOIN LATERAL (
       SELECT count(*) AS attempts, max(attempt_date) FILTER (WHERE result = 'solved') AS solved_date
       FROM coding_attempts WHERE problem_id = p.id) s ON true
     ${listId === undefined ? '' : 'WHERE i.list_id = $1'}
     ORDER BY i.list_id, i.position, i.id`,
    listId === undefined ? [] : [listId],
  );
  return rows;
}

export async function listAll(db: Db) {
  const { rows } = await db.query<ListRow>(
    `SELECT id, name, to_char(target_date, 'YYYY-MM-DD') AS "targetDate"
     FROM coding_goal_lists ORDER BY name`,
  );
  return rows;
}

export async function getList(db: Db, id: number) {
  const { rows } = await db.query<ListRow>(
    `SELECT id, name, to_char(target_date, 'YYYY-MM-DD') AS "targetDate"
     FROM coding_goal_lists WHERE id = $1`,
    [id],
  );
  return rows[0];
}

// The ids of the items whose problem was solved on the day.
export async function solvedItemIds(db: Db, day: string) {
  const { rows } = await db.query<{ id: number }>(
    `SELECT DISTINCT i.id FROM coding_goal_items i
     JOIN coding_problems p ON p.site = i.site AND p.problem_key = i.problem_key
     JOIN coding_attempts a ON a.problem_id = p.id
     WHERE a.attempt_date = $1 AND a.result = 'solved'`,
    [day],
  );
  return new Set(rows.map((row) => row.id));
}

export async function deleteList(db: Db, id: number) {
  const { rows } = await db.query<{ name: string }>(
    `DELETE FROM coding_goal_lists WHERE id = $1 RETURNING name`,
    [id],
  );
  return rows[0]?.name;
}
