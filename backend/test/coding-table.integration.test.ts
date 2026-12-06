import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Pool } from 'pg';

import { withApi } from './helpers.js';

const url = process.env['TEST_DATABASE_URL'];

type Row = {
  site: string;
  problemKey: string;
  title: string;
  url: string | null;
  level: number | null;
  order: number | null;
  stage: string;
  topic: string;
  problemId: number | null;
  attemptCount: number;
  hasCode: boolean;
  status: string | null;
  solvedOn: string | null;
};

test('a Baekjoon problem links to its page on acmicpc.net', { skip: !url }, async (t) => {
  const pool = new Pool({ connectionString: url });
  const cleanup = () => pool.query(`DELETE FROM coding_problems WHERE problem_key = '9997'`);
  await cleanup();
  t.after(async () => {
    await cleanup();
    await pool.end();
  });
  await pool.query(
    `INSERT INTO coding_problems (site, problem_key, title) VALUES ('baekjoon', '9997', 'Link')`,
  );
  await withApi(pool, async (call) => {
    const { data } = await call('/api/coding/table');
    const row = (data['problems'] as Row[]).find((r) => r.problemKey === '9997');
    assert.equal(row?.url, 'https://www.acmicpc.net/problem/9997');
  });
});
