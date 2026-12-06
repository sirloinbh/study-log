import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isolatedPool, withApi } from './helpers.js';

const url = process.env['TEST_DATABASE_URL'];

type Result = { title: string; href: string; kind: string; snippet: string };

// #514: the search against the real tables, in a schema of its own. Skipped (not passed) without a test database.
test(
  'a word from a saved study log and textbook finds it; % matches literally',
  { skip: !url },
  async (t) => {
    const pool = await isolatedPool(url, t);
    const textbook = await pool.query<{ id: string }>(
      "INSERT INTO textbooks (title, author) VALUES ('Zq514 Algebra', 'Strang') RETURNING id",
    );
    const log = await pool.query<{ id: string }>(
      "INSERT INTO study_logs (study_date, start_time, end_time, duration_minutes, memo, status) VALUES ('2026-11-10', '09:00', '10:30', 90, 'zq514 proofs and algebra', 'done') RETURNING id",
    );
    await withApi(pool, async (call) => {
      const found = (await call('/api/search?q=ZQ514')).data['results'] as Result[];
      assert.deepEqual(found.map((r) => r.href).sort(), [
        `/?edit=${log.rows[0]?.id}`,
        '/textbooks',
      ]);
      assert.equal(
        found.find((r) => r.href.startsWith('/?edit='))?.snippet,
        'Study log · 2026-11-10 · done',
      );
      const both = (await call('/api/search?q=zq514%20proofs')).data['results'] as Result[];
      assert.deepEqual(
        both.map((r) => r.href),
        [`/?edit=${log.rows[0]?.id}`],
      );
      // A literal % after the word matches nothing; as a wildcard it would match the rows above.
      assert.deepEqual((await call('/api/search?q=zq514%25')).data['results'], []);
    });
    assert.ok(textbook.rows[0]);
  },
);
