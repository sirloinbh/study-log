import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Pool } from 'pg';

import { operations } from '../src/openapi.js';
import { withApi } from './helpers.js';
import { expectResponse } from './standard/response.js';

const url = process.env['TEST_DATABASE_URL'];

// #670: the coding routes the other API tests do not call on their success path. Every answer of the coding and exercise
// routes is also checked against its `response` schema by test/answer-check.ts.
// Requires a dedicated test DB with database/migrations applied. Skipped (not passed) without it.
test(
  'the solved.ac lookup, the summary and a problem edit answer as the OpenAPI document says',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    const cleanup = () => pool.query(`DELETE FROM coding_problems WHERE problem_key = 'zz-resp-1'`);
    await cleanup();
    t.after(async () => {
      await cleanup();
      await pool.end();
    });
    await withApi(
      pool,
      async (call) => {
        const found = await call('/api/coding/solvedac/problems/1000');
        assert.equal(found.status, 200);
        expectResponse(operations, 'GET /api/coding/solvedac/problems/:number', found);

        const summary = await call('/api/coding/summary');
        assert.equal(summary.status, 200);
        expectResponse(operations, 'GET /api/coding/summary', summary);

        const made = await call('/api/coding/problems', {
          method: 'POST',
          body: { site: 'other', problemKey: 'zz-resp-1', title: 'Response check' },
        });
        assert.equal(made.status, 201);
        expectResponse(operations, 'POST /api/coding/problems', made);
        const id = (made.data['problem'] as { id: number }).id;
        const edited = await call(`/api/coding/problems/${id}`, {
          method: 'PUT',
          body: { title: 'Response check 2', url: 'https://example.com/p' },
        });
        assert.equal(edited.status, 200);
        expectResponse(operations, 'PUT /api/coding/problems/:id', edited);
        const missing = await call('/api/coding/problems/999999999', {
          method: 'PUT',
          body: { title: 'x' },
        });
        assert.equal(missing.status, 404);
        expectResponse(operations, 'PUT /api/coding/problems/:id', missing);
      },
      {
        today: () => '2098-06-01',
        solvedAcClient: {
          problem: async (number) => ({ id: number, title: 'A+B', level: 1, tags: ['math'] }),
          solvedPage: async () => ({ total: 0, items: [] }),
        },
      },
    );
  },
);
