import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Pool } from 'pg';

import { withApi } from './helpers.js';

const url = process.env['TEST_DATABASE_URL'];
const key = 'zz-memo-test';

// A pasted answer from Claude: a heading, a numbered list, a fenced Python block with tabs, blank
// lines and trailing spaces, and a hard break. It must come back exactly as it went in.
const answer = [
  '## Approach',
  '',
  '1. Read `n`',
  '2. Sum the digits  ',
  '',
  '```python',
  'def solve(n):',
  '\tif n < 10:',
  '\t\treturn n',
  '',
  '    return sum(map(int, str(n)))   ',
  '```',
  '',
].join('\r\n');

// Requires a dedicated test DB with database/migrations applied. Skipped (not passed) without it.
test(
  'a problem memo keeps a pasted answer unchanged and refuses one that is too long',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    const cleanup = () =>
      pool.query(`DELETE FROM coding_problems WHERE problem_key LIKE 'zz-memo-%'`);
    await cleanup();
    t.after(async () => {
      await cleanup();
      await pool.end();
    });
    await withApi(pool, async (call) => {
      const made = await call('/api/coding/problems', {
        method: 'POST',
        body: {
          site: 'other',
          problemKey: key,
          title: 'Memo test',
          attempt: { result: 'failed', notes: 'an attempt note' },
        },
      });
      assert.equal(made.status, 201);
      const problem = made.data['problem'] as { id: number; memo: string };
      assert.equal(problem.memo, '', 'a new problem has an empty memo');

      const saved = await call(`/api/coding/problems/${problem.id}/memo`, {
        method: 'PUT',
        body: { memo: answer },
      });
      assert.equal(saved.status, 200);
      assert.equal((saved.data['problem'] as { memo: string }).memo, answer);

      const detail = await call(`/api/coding/problems/${problem.id}`);
      assert.equal((detail.data['problem'] as { memo: string }).memo, answer, 'saved unchanged');
      const attempts = detail.data['attempts'] as { notes: string }[];
      assert.equal(
        attempts[0]?.notes,
        'an attempt note',
        'the attempt notes stay on their attempts',
      );

      const cleared = await call(`/api/coding/problems/${problem.id}/memo`, {
        method: 'PUT',
        body: { memo: '' },
      });
      assert.equal((cleared.data['problem'] as { memo: string }).memo, '');

      const atLimit = 'a'.repeat(50000);
      const full = await call(`/api/coding/problems/${problem.id}/memo`, {
        method: 'PUT',
        body: { memo: atLimit },
      });
      assert.equal(full.status, 200);
      const tooLong = await call(`/api/coding/problems/${problem.id}/memo`, {
        method: 'PUT',
        body: { memo: `${atLimit}a` },
      });
      assert.equal(tooLong.status, 400);
      assert.match(String(tooLong.data['error']), /memo must be at most 50000 characters/);
      const after = await call(`/api/coding/problems/${problem.id}`);
      assert.equal(
        (after.data['problem'] as { memo: string }).memo,
        atLimit,
        'a refused memo changes nothing',
      );

      assert.equal(
        (await call(`/api/coding/problems/${problem.id}/memo`, { method: 'PUT', body: {} })).status,
        400,
      );
      assert.equal(
        (await call('/api/coding/problems/999999999/memo', { method: 'PUT', body: { memo: 'x' } }))
          .status,
        404,
      );
    });
  },
);

test('a problem can be added with its memo', { skip: !url }, async (t) => {
  const pool = new Pool({ connectionString: url });
  const cleanup = () =>
    pool.query(`DELETE FROM coding_problems WHERE problem_key LIKE 'zz-memo-%'`);
  await cleanup();
  t.after(async () => {
    await cleanup();
    await pool.end();
  });
  await withApi(pool, async (call) => {
    const made = await call('/api/coding/problems', {
      method: 'POST',
      body: { site: 'other', problemKey: `${key}-new`, title: 'With memo', memo: answer },
    });
    assert.equal(made.status, 201);
    assert.equal((made.data['problem'] as { memo: string }).memo, answer);
    const table = await call('/api/coding/table');
    assert.ok(
      (table.data['problems'] as { problemKey: string }[]).some(
        (r) => r.problemKey === `${key}-new`,
      ),
    );
  });
});
