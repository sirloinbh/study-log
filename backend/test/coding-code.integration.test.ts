import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Pool } from 'pg';

import { withApi } from './helpers.js';

const url = process.env['TEST_DATABASE_URL'];
const key = 'zz-code-test';

// Code with tabs, blank lines, trailing spaces and CRLF: it must come back exactly as it went in.
const code = ['def solve(n):', '\tif n < 10:', '\t\treturn n', '', '    return n % 9   ', ''].join(
  '\r\n',
);

type Attempt = { id: number; language: string; code: string; notes: string; result: string };

// Requires a dedicated test DB with database/migrations applied. Skipped (not passed) without it.
test(
  'each attempt keeps its own answer code unchanged, with a limit',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    const cleanup = () => pool.query(`DELETE FROM coding_problems WHERE problem_key = $1`, [key]);
    await cleanup();
    t.after(async () => {
      await cleanup();
      await pool.end();
    });
    await withApi(pool, async (call) => {
      const made = await call('/api/coding/problems', {
        method: 'POST',
        body: { site: 'other', problemKey: key, title: 'Code test', attempt: { result: 'failed' } },
      });
      assert.equal(made.status, 201);
      const problem = made.data['problem'] as { id: number };
      const first = (made.data['attempts'] as Attempt[])[0]!;
      assert.equal(first.language, 'Python', 'the language defaults to Python');
      assert.equal(first.code, '', 'an attempt starts without code');

      const second = await call(`/api/coding/problems/${problem.id}/attempts`, {
        method: 'POST',
        body: { date: '2098-01-02', result: 'solved', code },
      });
      assert.equal(second.status, 201);
      const added = second.data['attempt'] as Attempt;
      assert.equal(added.code, code, 'saved unchanged');

      // A different language and code on an edit; an edit that leaves the code out keeps it.
      const edited = await call(`/api/coding/attempts/${added.id}`, {
        method: 'PUT',
        body: { result: 'solved', language: 'C++', notes: 'n', code: `${code}// more` },
      });
      assert.equal((edited.data['attempt'] as Attempt).code, `${code}// more`);
      const kept = await call(`/api/coding/attempts/${added.id}`, {
        method: 'PUT',
        body: { result: 'partial', language: 'C++', notes: 'n2' },
      });
      assert.equal(
        (kept.data['attempt'] as Attempt).code,
        `${code}// more`,
        'a left-out code stays',
      );
      assert.equal((kept.data['attempt'] as Attempt).result, 'partial');

      // Each attempt has its own code: the first one is still empty.
      const detail = await call(`/api/coding/problems/${problem.id}`);
      const attempts = detail.data['attempts'] as Attempt[];
      assert.equal(attempts.length, 2);
      assert.deepEqual(
        attempts.map((a) => a.code === ''),
        [false, true],
      );

      const table = await call('/api/coding/table');
      const row = (table.data['problems'] as { problemKey: string; hasCode: boolean }[]).find(
        (r) => r.problemKey === key,
      );
      assert.equal(row?.hasCode, true, 'the table knows the problem has code');

      // Clearing is an empty string, which is not "left out".
      const cleared = await call(`/api/coding/attempts/${added.id}`, {
        method: 'PUT',
        body: { result: 'partial', code: '' },
      });
      assert.equal((cleared.data['attempt'] as Attempt).code, '');

      const limit = 20000;
      const atLimit = await call(`/api/coding/attempts/${added.id}`, {
        method: 'PUT',
        body: { result: 'solved', code: 'x'.repeat(limit) },
      });
      assert.equal(atLimit.status, 200);
      const over = await call(`/api/coding/attempts/${added.id}`, {
        method: 'PUT',
        body: { result: 'solved', code: 'x'.repeat(limit + 1) },
      });
      assert.equal(over.status, 400);
      assert.match(String(over.data['error']), /code must be at most 20000 characters/);
      const newOver = await call(`/api/coding/problems/${problem.id}/attempts`, {
        method: 'POST',
        body: { result: 'solved', code: 'x'.repeat(limit + 1) },
      });
      assert.equal(newOver.status, 400);
      const after = await call(`/api/coding/problems/${problem.id}`);
      const stored = (after.data['attempts'] as Attempt[]).find((a) => a.id === added.id);
      assert.equal(stored?.code.length, limit, 'a refused code changes nothing');
    });
  },
);
