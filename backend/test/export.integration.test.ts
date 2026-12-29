import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Pool } from 'pg';

import { exportedTables, exportFileSchema } from '../src/export-all.js';
import { operations } from '../src/openapi.js';
import { withApi } from './helpers.js';
import { expectResponse } from './standard/response.js';

const url = process.env['TEST_DATABASE_URL'];

// Requires a dedicated test DB with database/migrations applied. Skipped (not passed) without it.
test(
  'exports read the real tables: CSV escaping, grouped exercises with answers, retrospectives',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    // Far-future dates and a marker title keep these rows apart from anything else in the test DB.
    const title = 'export364-textbook';
    const cleanup = async () => {
      await pool.query(
        `DELETE FROM study_logs WHERE study_date BETWEEN '7002-01-01' AND '7002-12-31'`,
      );
      await pool.query('DELETE FROM textbooks WHERE title = $1', [title]);
      await pool.query(
        `DELETE FROM retrospectives WHERE period_start BETWEEN '7002-01-01' AND '7002-12-31'`,
      );
    };
    await cleanup();
    t.after(async () => {
      await cleanup();
      await pool.end();
    });

    const book = await pool.query<{ id: number }>(
      'INSERT INTO textbooks (title) VALUES ($1) RETURNING id',
      [title],
    );
    const textbookId = book.rows[0]!.id;
    const chapter = await pool.query<{ id: number }>(
      `INSERT INTO textbook_contents (textbook_id, parent_id, position, number, title)
       VALUES ($1, NULL, 0, '1', 'Vectors') RETURNING id`,
      [textbookId],
    );
    const contentId = chapter.rows[0]!.id;
    const exercise = await pool.query<{ id: number }>(
      `INSERT INTO exercises (textbook_id, content_id, number, body, important)
       VALUES ($1, $2, '3', 'Find u, v.', true) RETURNING id`,
      [textbookId, contentId],
    );
    await pool.query('INSERT INTO exercise_answers (exercise_id, body) VALUES ($1, $2)', [
      exercise.rows[0]!.id,
      'u = 1',
    ]);
    await pool.query(
      `INSERT INTO study_logs (study_date, start_time, end_time, duration_minutes, memo, status,
         textbook_id, content_id)
       VALUES ('7002-03-01', '09:00', '10:30', 90, E'first, "quoted"\nsecond', 'done', $1, $2),
              ('7002-03-02', '09:00', '09:30', 30, '=1+1', 'done', NULL, NULL)`,
      [textbookId, contentId],
    );

    // A log that finished several chapters (#480) shows them all in finished_chapters, in textbook order: these were added
    // after chapter 1, the section last, and one of them stands before it (#784).
    const second = await pool.query<{ id: number }>(
      `INSERT INTO textbook_contents (textbook_id, parent_id, position, number, title)
       VALUES ($1, NULL, 2, '2', 'Matrices') RETURNING id`,
      [textbookId],
    );
    await pool.query('UPDATE textbook_contents SET position = 1 WHERE id = $1', [contentId]);
    const intro = await pool.query<{ id: number }>(
      `INSERT INTO textbook_contents (textbook_id, parent_id, position, number, title)
       VALUES ($1, NULL, 0, '0', 'Preface') RETURNING id`,
      [textbookId],
    );
    const section = await pool.query<{ id: number }>(
      `INSERT INTO textbook_contents (textbook_id, parent_id, position, number, title)
       VALUES ($1, $2, 0, '1.1', 'Length') RETURNING id`,
      [textbookId, contentId],
    );
    await pool.query(
      `INSERT INTO exercises (textbook_id, content_id, number, body)
       VALUES ($1, $2, '9', 'Preface problem')`,
      [textbookId, intro.rows[0]!.id],
    );
    await pool.query(
      `INSERT INTO study_log_contents (study_log_id, textbook_id, content_id)
       SELECT l.id, $1, c FROM study_logs l, unnest($2::bigint[]) AS c
       WHERE l.study_date = '7002-03-01'`,
      [textbookId, [contentId, second.rows[0]!.id, intro.rows[0]!.id, section.rows[0]!.id]],
    );

    await withApi(pool, async (call) => {
      const csv = await call('/api/export/study-logs.csv?from=7002-03-01&to=7002-03-02');
      assert.equal(csv.status, 200);
      const text = csv.bytes.toString();
      const lines = text.slice(1).split('\r\n');
      assert.equal(
        lines[0],
        'id,date,start,end,minutes,status,type,textbook,chapter_number,chapter,finished_chapters,understanding,goal_achieved,memo',
      );
      assert.match(
        text,
        /7002-03-01,09:00,10:30,90,done,new,export364-textbook,1,Vectors,0 Preface; 1 Vectors; 1\.1 Length; 2 Matrices,,,"first, ""quoted""\nsecond"\r\n/,
      );
      assert.match(text, /7002-03-02,09:00,09:30,30,done,new,,,,,,,'=1\+1\r\n$/);

      const narrow = await call('/api/export/study-logs.csv?from=7002-03-02&to=7002-03-02');
      assert.equal(
        narrow.bytes.toString().split('\r\n').length,
        3,
        'header, one row, trailing break',
      );

      const today = new Date().toISOString().slice(0, 10);
      const exercises = await call(`/api/export/exercises.md?from=${today}`);
      assert.equal(exercises.status, 200);
      const markdown = exercises.bytes.toString();
      assert.match(
        markdown,
        /## export364-textbook\n\n### 0 Preface\n\n#### Problem 9\n\nPreface problem\n\n### 1 Vectors\n\n#### Problem 3 \(important\)\n\nFind u, v\.\n\n\*\*Answer\*\*\n\nu = 1\n/,
      );
    });
  },
);

test(
  'the full JSON export has every table, passes the file schema and holds the rows',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    const title = 'export584-textbook';
    const cleanup = () => pool.query('DELETE FROM textbooks WHERE title = $1', [title]);
    await cleanup();
    t.after(async () => {
      await cleanup();
      await pool.end();
    });
    await pool.query('INSERT INTO textbooks (title) VALUES ($1)', [title]);
    for (const table of exportedTables) {
      const found = await pool.query('SELECT to_regclass($1) AS found', [table]);
      assert.ok(found.rows[0].found, `${table} must exist in the database`);
    }

    // #758: the service date names the file, not the UTC date of the moment it is written.
    const exportAll: Parameters<typeof withApi>[1] = async (call) => {
      const res = await call('/api/export/all.json');
      assert.equal(res.status, 200);
      assert.equal(
        res.headers.get('content-disposition'),
        'attachment; filename="study-log-all-2026-11-23.json"',
      );
      const file = JSON.parse(res.bytes.toString());
      expectResponse(operations, 'GET /api/export/all.json', { status: res.status, data: file });
      const parsed = exportFileSchema.parse(file);
      assert.deepEqual(Object.keys(file.tables), [...exportedTables]);
      assert.ok(parsed.tables.textbooks.some((row) => row['title'] === title));
      assert.ok(!('calendar_connection' in file.tables), 'the encrypted token is never exported');
      assert.ok(Math.abs(Date.now() - Date.parse(parsed.exportedAt)) < 60_000);
    };
    await withApi(pool, exportAll, { today: () => '2026-11-23' });
  },
);
