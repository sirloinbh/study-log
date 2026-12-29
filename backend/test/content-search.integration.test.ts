import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';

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
        `/textbooks?book=${textbook.rows[0]?.id}`,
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

test('each kind of record has its own address (#786)', { skip: !url }, async (t) => {
  const pool = await isolatedPool(url, t);
  const add = async (sql: string, values: unknown[] = []) =>
    (await pool.query<{ id: number }>(`${sql} RETURNING id`, values)).rows[0]!.id;
  const book = await add("INSERT INTO textbooks (title) VALUES ('zq786 book')");
  const section = await add(
    `INSERT INTO textbook_contents (textbook_id, parent_id, position, number, title)
     VALUES ($1, NULL, 0, '1', 'zq786 section')`,
    [book],
  );
  const exercise = await add(
    `INSERT INTO exercises (textbook_id, content_id, number, body)
     VALUES ($1, $2, '3', 'zq786 exercise')`,
    [book, section],
  );
  await add(
    `INSERT INTO retrospectives (kind, period_start, period_end, body)
     VALUES ('monthly', '2026-11-01', '2026-11-30', 'zq786 retrospective')`,
  );
  await add(
    "INSERT INTO coding_problems (site, problem_key, title) VALUES ('other', 'k1', 'zq786 A+B & C')",
  );
  const schedule = await add(
    `INSERT INTO schedules (title, start_date, end_date, weekday_minutes, rest_day_minutes)
     VALUES ('zq786 schedule', '2026-11-01', '2026-11-30', 60, 60)`,
  );
  await withApi(pool, async (call) => {
    const found = (await call('/api/search?q=zq786')).data['results'] as Result[];
    // The order of the parameters does not matter to the pages.
    const parts = found.map(({ href }) => {
      const { pathname, searchParams } = new URL(href, 'http://app.test');
      return [pathname, Object.fromEntries(searchParams)] as const;
    });
    const expected = [
      ['/textbooks', { book: String(book) }],
      ['/textbooks', { book: String(book), section: String(section) }],
      ['/textbooks', { book: String(book), section: String(section), exercise: String(exercise) }],
      ['/retrospectives', { kind: 'monthly', date: '2026-11-01' }],
      ['/coding', { q: 'zq786 A+B & C' }],
      ['/schedules', { schedule: String(schedule) }],
    ] as const;
    assert.equal(parts.length, expected.length);
    for (const one of expected)
      assert.ok(
        parts.some((part) => isDeepStrictEqual(part, one)),
        JSON.stringify(one),
      );
  });
});
