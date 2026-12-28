import type { Pool, PoolClient } from 'pg';

import { firstRow } from '../rows.js';

// The SQL of exercises, their answers and translations (#583). Every function takes the pool or the
// transaction's client and only reads or writes rows: the rules live in service.ts, the HTTP in routes.

export type Db = Pick<Pool | PoolClient, 'query'>;

export const columns = `id, textbook_id AS "textbookId", content_id AS "contentId",
  number, body, important`;

const translationColumns = `t.body, t.answer, t.model,
  to_char(t.updated_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') AS "updatedAt",
  (t.source_body <> e.body OR t.source_answer IS DISTINCT FROM a.body) AS stale`;

export type Exercise = {
  id: number;
  textbookId: number;
  contentId: number;
  number: string;
  body: string;
  important: boolean;
};

/** Whether the chapter exists in the textbook; `lock` keeps it from being deleted until the transaction ends. */
export async function chapterExists(
  db: Db,
  textbookId: number,
  contentId: number,
  lock: 'none' | 'share' = 'none',
) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM textbook_contents WHERE id = $1 AND textbook_id = $2${lock === 'share' ? ' FOR SHARE' : ''}`,
    [contentId, textbookId],
  );
  return Boolean(rowCount);
}

/** Whether the user sees the exercise; keeps it from being deleted until the transaction ends. */
export async function holdExercise(db: Db, id: number) {
  // Row-level security hides other users' exercises here, but not from a child row's foreign key.
  const { rowCount } = await db.query('SELECT 1 FROM exercises WHERE id = $1 FOR KEY SHARE', [id]);
  return Boolean(rowCount);
}

export async function listChapterExercises(db: Db, textbookId: number, contentId: number) {
  const { rows } = await db.query<Exercise>(
    `SELECT ${columns} FROM exercises WHERE textbook_id = $1 AND content_id = $2 ORDER BY id`,
    [textbookId, contentId],
  );
  return rows;
}

/** Which of the textbook and the chapter (when one is asked for) exist. */
export async function textbookAndChapterExist(
  db: Db,
  textbookId: number,
  contentId: number | undefined,
) {
  const { rows } = await db.query<{ textbook: boolean; content: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM textbooks WHERE id = $1) AS textbook,
       EXISTS (SELECT 1 FROM textbook_contents WHERE id = $2 AND textbook_id = $1) AS content`,
    [textbookId, contentId ?? null],
  );
  return firstRow(rows);
}

// Walks the tree from the top-level chapters, or from the one chapter asked for, keeping the
// sibling positions on the way down so the rows come out in contents order.
export async function listTextbookExercises(
  db: Db,
  textbookId: number,
  contentId: number | undefined,
  important: boolean | undefined,
) {
  const { rows } = await db.query<Exercise>(
    `WITH RECURSIVE tree AS (
       SELECT id AS node, ARRAY[position] AS path FROM textbook_contents
       WHERE textbook_id = $1 AND (CASE WHEN $2::bigint IS NULL THEN parent_id IS NULL
                                        ELSE id = $2 END)
       UNION ALL
       SELECT c.id, t.path || c.position FROM textbook_contents c
       JOIN tree t ON c.textbook_id = $1 AND c.parent_id = t.node
     )
     SELECT ${columns} FROM exercises JOIN tree ON tree.node = content_id
     WHERE textbook_id = $1 AND ($3::boolean IS NULL OR important = $3)
     ORDER BY tree.path, id`,
    [textbookId, contentId ?? null, important ?? null],
  );
  return rows;
}

export async function insertExercise(
  db: Db,
  textbookId: number,
  contentId: number,
  exercise: { number: string; body: string; important: boolean },
) {
  const { rows } = await db.query<Exercise>(
    `INSERT INTO exercises (textbook_id, content_id, number, body, important)
     VALUES ($1, $2, $3, $4, $5) RETURNING ${columns}`,
    [textbookId, contentId, exercise.number, exercise.body, exercise.important],
  );
  return firstRow(rows);
}

export async function insertAnswer(db: Db, exerciseId: number, body: string) {
  await db.query('INSERT INTO exercise_answers (exercise_id, body) VALUES ($1, $2)', [
    exerciseId,
    body,
  ]);
}

export async function getExercise(db: Db, id: number) {
  const { rows } = await db.query<Exercise>(`SELECT ${columns} FROM exercises WHERE id = $1`, [id]);
  return rows[0];
}

export async function updateExercise(
  db: Db,
  id: number,
  exercise: { number: string; body: string; important: boolean },
) {
  const { rows } = await db.query<Exercise>(
    `UPDATE exercises SET number = $2, body = $3, important = $4, updated_at = now()
     WHERE id = $1 RETURNING ${columns}`,
    [id, exercise.number, exercise.body, exercise.important],
  );
  return rows[0];
}

export async function setImportant(db: Db, id: number, important: boolean) {
  const { rows } = await db.query<Exercise>(
    `UPDATE exercises SET important = $2, updated_at = now() WHERE id = $1 RETURNING ${columns}`,
    [id, important],
  );
  return rows[0];
}

export async function deleteExercise(db: Db, id: number) {
  const { rowCount } = await db.query('DELETE FROM exercises WHERE id = $1', [id]);
  return Boolean(rowCount);
}

export async function exerciseExists(db: Db, id: number) {
  const { rowCount } = await db.query('SELECT 1 FROM exercises WHERE id = $1', [id]);
  return Boolean(rowCount);
}

/** The answer text, `null` when there is none, `undefined` when the exercise does not exist. */
export async function getAnswerBody(db: Db, id: number) {
  const { rows } = await db.query<{ body: string | null }>(
    `SELECT a.body FROM exercises e LEFT JOIN exercise_answers a ON a.exercise_id = e.id
     WHERE e.id = $1`,
    [id],
  );
  return rows[0] ? rows[0].body : undefined;
}

export async function upsertAnswer(db: Db, id: number, body: string) {
  const { rows } = await db.query(
    `INSERT INTO exercise_answers (exercise_id, body) VALUES ($1, $2)
     ON CONFLICT (exercise_id) DO UPDATE SET body = EXCLUDED.body, updated_at = now()
     RETURNING exercise_id AS "exerciseId", body`,
    [id, body],
  );
  return rows[0];
}

/** Locks the exercises of the chapter among `ids` in id order (so two saves never deadlock); returns how many were found. */
export async function lockChapterExercises(
  db: Db,
  textbookId: number,
  contentId: number,
  ids: number[],
) {
  const { rows } = await db.query(
    `SELECT id FROM exercises
     WHERE id = ANY($1::bigint[]) AND textbook_id = $2 AND content_id = $3
     ORDER BY id FOR UPDATE`,
    [ids, textbookId, contentId],
  );
  return rows.length;
}

export async function upsertAnswers(db: Db, ids: number[], bodies: string[]) {
  await db.query(
    `INSERT INTO exercise_answers (exercise_id, body)
     SELECT * FROM unnest($1::bigint[], $2::text[])
     ON CONFLICT (exercise_id) DO UPDATE SET body = EXCLUDED.body, updated_at = now()`,
    [ids, bodies],
  );
}

export async function deleteAnswer(db: Db, id: number) {
  const { rowCount } = await db.query('DELETE FROM exercise_answers WHERE exercise_id = $1', [id]);
  return Boolean(rowCount);
}

/** The translation of one exercise; `undefined` when the exercise does not exist, `null` when it is not translated. */
export async function getTranslation(db: Db, id: number) {
  const { rows } = await db.query(
    `SELECT e.id, t.exercise_id AS "translated", ${translationColumns}
     FROM exercises e LEFT JOIN exercise_answers a ON a.exercise_id = e.id
     LEFT JOIN exercise_translations t ON t.exercise_id = e.id WHERE e.id = $1`,
    [id],
  );
  if (rows.length === 0) return undefined;
  const { translated, id: _id, ...translation } = rows[0];
  return translated === null ? null : translation;
}

export async function getTranslationSource(db: Db, id: number) {
  const { rows } = await db.query<{ body: string; answer: string | null }>(
    `SELECT e.body, a.body AS answer FROM exercises e
     LEFT JOIN exercise_answers a ON a.exercise_id = e.id WHERE e.id = $1`,
    [id],
  );
  return rows[0];
}

export async function upsertTranslation(
  db: Db,
  id: number,
  translated: { body: string; answer: string | null; model: string },
  source: { body: string; answer: string | null },
) {
  await db.query(
    `INSERT INTO exercise_translations
       (exercise_id, body, answer, source_body, source_answer, model)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (exercise_id) DO UPDATE SET body = EXCLUDED.body, answer = EXCLUDED.answer,
       source_body = EXCLUDED.source_body, source_answer = EXCLUDED.source_answer,
       model = EXCLUDED.model, updated_at = now()`,
    [id, translated.body, translated.answer, source.body, source.answer, translated.model],
  );
}

export async function getSavedTranslation(db: Db, id: number) {
  const { rows } = await db.query(
    `SELECT ${translationColumns} FROM exercises e
     LEFT JOIN exercise_answers a ON a.exercise_id = e.id
     JOIN exercise_translations t ON t.exercise_id = e.id WHERE e.id = $1`,
    [id],
  );
  return rows[0];
}
