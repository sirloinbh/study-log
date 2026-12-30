import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

import { Pool } from 'pg';

import { problemOfTheDay } from '../src/coding-daily-problem.js';

// Everything runs in one transaction that is rolled back, so other rows of the test DB do not matter.
test(
  'the problem of the day comes from the goal lists with the newest attempt',
  { skip: !process.env['TEST_DATABASE_URL'] },
  async () => {
    const pool = new Pool({ connectionString: process.env['TEST_DATABASE_URL'] });
    const db = await pool.connect();
    const key = randomUUID();
    try {
      await db.query('BEGIN');
      await db.query('DELETE FROM coding_goal_lists');
      assert.equal((await problemOfTheDay(db, '2026-12-28')).problem, null);
      const list = await db.query<{ id: number }>(
        'INSERT INTO coding_goal_lists (name) VALUES ($1) RETURNING id',
        [key],
      );
      await db.query(
        `INSERT INTO coding_goal_items (list_id, site, problem_key, title, topic, level, target_date, position)
         VALUES ($1, 'leetcode', $2, 'First', 'Arrays', 1, NULL, 0),
                ($1, 'leetcode', $3, 'Second', 'Graphs', 2, NULL, 1),
                ($1, 'other', $4, 'Dated', '', NULL, '2027-01-04', 2)`,
        [list.rows[0]!.id, `${key}-1`, `${key}-2`, `${key}-3`],
      );
      const title = async (date: string) => (await problemOfTheDay(db, date)).problem?.title;
      assert.equal(await title('2026-12-28'), 'First');
      assert.equal(await title('2026-12-29'), 'Second');
      assert.equal(await title('2027-01-04'), 'Dated');

      const problem = await db.query<{ id: number }>(
        `INSERT INTO coding_problems (site, problem_key, title) VALUES ('leetcode', $1, 'First') RETURNING id`,
        [`${key}-1`],
      );
      await db.query(
        `INSERT INTO coding_attempts (problem_id, attempt_date, result, language, notes, code)
         VALUES ($1, '2099-12-27', 'failed', '', 'old', ''),
                ($1, '2099-12-28', 'solved', 'python', 'two pointers', repeat('x', 9000))`,
        [problem.rows[0]!.id],
      );
      const day = await problemOfTheDay(db, '2026-12-28');
      assert.equal(day.problem?.title, 'Second');
      assert.equal(day.problem.url, `https://leetcode.com/problems/${key}-2/`);
      assert.equal(day.problem.attempts, 0);
      assert.equal(day.latestAttempt?.['notes'], 'two pointers');
      assert.equal(String(day.latestAttempt['code']).length, 8000);
    } finally {
      await db.query('ROLLBACK');
      db.release();
      await pool.end();
    }
  },
);
