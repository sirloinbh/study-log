import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Pool } from 'pg';

import type { HolidayFetcher } from '../src/holidays.js';
import { withApi } from './helpers.js';

const url = process.env['TEST_DATABASE_URL'];

const keyOf = (n: number) => `00000000-0000-4000-8000-${String(582000 + n).padStart(12, '0')}`;

// Requires a dedicated test DB with database/migrations applied. Skipped (not passed) without it.
test(
  'creates sent again with one Idempotency-Key add one row (#582)',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    const cleanup = async () => {
      await pool.query("DELETE FROM study_logs WHERE study_date = '7582-01-01'");
      await pool.query("DELETE FROM coding_problems WHERE problem_key = '9582'");
      await pool.query("DELETE FROM textbooks WHERE title = '[통합테스트 멱등성]'");
      await pool.query(
        "DELETE FROM schedules WHERE start_date BETWEEN '8039-01-01' AND '8039-12-31'",
      );
      await pool.query('DELETE FROM holiday_years WHERE year BETWEEN 8039 AND 8040');
      await pool.query(
        "DELETE FROM holidays WHERE holiday_date BETWEEN '8039-01-01' AND '8040-12-31'",
      );
      await pool.query('DELETE FROM request_keys WHERE key::text LIKE $1', [
        '00000000-0000-4000-8000-000000582%',
      ]);
    };
    await cleanup();
    t.after(async () => {
      await cleanup();
      await pool.end();
    });
    const count = async (sql: string) => Number((await pool.query(sql)).rows[0].count);
    const holidayFetcher: HolidayFetcher = async (year) => [
      { date: `${year}-01-01`, name: '1월1일' },
    ];

    await withApi(
      pool,
      async (call) => {
        const send = (path: string, body: unknown, n?: number) =>
          call(path, {
            method: 'POST',
            body,
            headers: n === undefined ? {} : { 'Idempotency-Key': keyOf(n) },
          });

        await t.test('a study log', async () => {
          const log = { studyDate: '7582-01-01', startTime: '09:00', endTime: '09:30' };
          const first = await send('/api/study-logs', log, 1);
          const again = await send('/api/study-logs', log, 1);
          assert.equal(first.status, 201);
          assert.equal(again.status, 201);
          assert.deepEqual(again.data, first.data);
          assert.equal(
            await count("SELECT count(*) FROM study_logs WHERE study_date = '7582-01-01'"),
            1,
          );
          // The same key with another body is refused, and adds nothing.
          const other = await send('/api/study-logs', { ...log, endTime: '10:00' }, 1);
          assert.equal(other.status, 409);
          // Without a key, two sends are two logs, as before.
          await send('/api/study-logs', log);
          assert.equal(
            await count("SELECT count(*) FROM study_logs WHERE study_date = '7582-01-01'"),
            2,
          );
          const bad = await call('/api/study-logs', {
            method: 'POST',
            body: log,
            headers: { 'Idempotency-Key': 'nope' },
          });
          assert.equal(bad.status, 400);
        });

        await t.test('an exercise', async () => {
          const book = (await send('/api/textbooks', { title: '[통합테스트 멱등성]' })).data[
            'textbook'
          ] as { id: number };
          const chapter = (await send(`/api/textbooks/${book.id}/contents`, { title: '1장' })).data[
            'content'
          ] as { id: number };
          const path = `/api/textbooks/${book.id}/contents/${chapter.id}/exercises`;
          const exercise = { number: '1', body: 'Prove it.', important: false };
          const first = await send(path, exercise, 2);
          const again = await send(path, exercise, 2);
          assert.equal(first.status, 201);
          assert.deepEqual(again.data, first.data);
          assert.equal(
            await count(`SELECT count(*) FROM exercises WHERE content_id = ${chapter.id}`),
            1,
          );
          assert.equal((await send(path, { ...exercise, number: '2' }, 2)).status, 409);
        });

        await t.test('an attempt at an exercise, with one review step (#770)', async () => {
          const { rows } = await pool.query<{ id: number }>(
            `SELECT e.id FROM exercises e JOIN textbooks t ON t.id = e.textbook_id
             WHERE t.title = '[통합테스트 멱등성]'`,
          );
          const id = rows[0]!.id;
          const path = `/api/exercises/${id}/attempts`;
          const step = async () =>
            (await pool.query('SELECT step FROM exercise_reviews WHERE exercise_id = $1', [id]))
              .rows[0]?.step;
          assert.equal((await send(path, { result: 'wrong', date: '8039-02-01' })).status, 201);
          assert.equal(await step(), 1);
          const clean = { result: 'correct', date: '8039-02-02' };
          const first = await send(path, clean, 7);
          const again = await send(path, clean, 7);
          assert.equal(first.status, 201);
          assert.equal(again.status, 201);
          assert.deepEqual(again.data, first.data);
          assert.equal(await step(), 2, 'one attempt moves the review one step');
          assert.equal(
            await count(`SELECT count(*) FROM exercise_attempts WHERE exercise_id = ${id}`),
            2,
          );
          assert.equal((await send(path, { ...clean, hintUsed: true }, 7)).status, 409);
        });

        await t.test('the problems read from a file (#770)', async () => {
          const { rows } = await pool.query<{ id: number; bookId: number }>(
            `SELECT c.id, c.textbook_id AS "bookId" FROM textbook_contents c
             JOIN textbooks t ON t.id = c.textbook_id WHERE t.title = '[통합테스트 멱등성]'`,
          );
          const { id, bookId } = rows[0]!;
          const path = `/api/textbooks/${bookId}/contents/${id}/exercises/bulk`;
          const read = {
            exercises: [
              { number: '8', body: 'a' },
              { number: '9', body: 'b' },
            ],
          };
          const total = () => count(`SELECT count(*) FROM exercises WHERE content_id = ${id}`);
          const before = await total();
          const first = await send(path, read, 8);
          const again = await send(path, read, 8);
          assert.equal(first.status, 201, JSON.stringify(first.data));
          assert.equal(again.status, 201);
          assert.deepEqual(again.data, first.data);
          assert.equal(await total(), before + 2);
          // A refusal is not kept, so the same key can be sent again.
          const missing = `/api/textbooks/${bookId}/contents/999999999/exercises/bulk`;
          assert.equal((await send(missing, read, 9)).status, 404);
          assert.equal(
            await count(`SELECT count(*) FROM request_keys WHERE key = '${keyOf(9)}'`),
            0,
          );
        });

        await t.test('a coding problem, even though its repeat would be a duplicate', async () => {
          const problem = { site: 'baekjoon', problemKey: '9582', title: 'Retry me' };
          const first = await send('/api/coding/problems', problem, 3);
          const again = await send('/api/coding/problems', problem, 3);
          assert.equal(first.status, 201);
          assert.equal(again.status, 201);
          assert.deepEqual(again.data, first.data);
          // A new action (new key) for the same problem is the usual 409.
          assert.equal((await send('/api/coding/problems', problem, 4)).status, 409);
          assert.equal(
            await count("SELECT count(*) FROM coding_problems WHERE problem_key = '9582'"),
            1,
          );
        });

        await t.test('a schedule', async () => {
          const schedule = {
            title: '멱등성 일정',
            startDate: '8039-03-01',
            endDate: '8039-03-03',
            weekdayMinutes: 60,
            restDayMinutes: 60,
          };
          const first = await send('/api/schedules', schedule, 5);
          const again = await send('/api/schedules', schedule, 5);
          assert.equal(first.status, 201, JSON.stringify(first.data));
          assert.deepEqual(again.data, first.data);
          assert.equal(
            await count("SELECT count(*) FROM schedules WHERE start_date = '8039-03-01'"),
            1,
          );
        });

        await t.test('a failed first request stores nothing, so its retry runs again', async () => {
          const path = '/api/textbooks/999999999/contents/999999999/exercises';
          const exercise = { number: '1', body: 'x', important: false };
          assert.equal((await send(path, exercise, 6)).status, 404);
          assert.equal((await send(path, exercise, 6)).status, 404);
          assert.equal(
            await count(`SELECT count(*) FROM request_keys WHERE key = '${keyOf(6)}'`),
            0,
          );
        });
      },
      { today: () => '8039-03-01', scheduleCatchUp: false, holidayFetcher },
    );
  },
);
