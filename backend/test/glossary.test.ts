import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Pool } from 'pg';

import { glossaryInput, glossaryListQuery } from '../src/glossary.js';
import { withApi } from './helpers.js';

// Validation must reject input before any query reaches the database.
const untouchedPool = {
  query: async () => {
    throw new Error('DB must not be queried for invalid input');
  },
  connect: async () => {
    throw new Error('DB must not be queried for invalid input');
  },
} as unknown as Pool;

test('invalid glossary entries are rejected with English messages before touching the DB', async () => {
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ title: 'x' }, /kind must be term or textbook/],
    [{ kind: 'note', title: 'x' }, /kind must be term or textbook/],
    [{ kind: 'term' }, /Enter the title/],
    [{ kind: 'term', title: '   ' }, /Enter the title/],
    [{ kind: 'term', title: 'a'.repeat(201) }, /title must be at most 200 characters/],
    [
      { kind: 'term', title: 'x', description: 'a'.repeat(50001) },
      /description must be at most 50000/,
    ],
    [{ kind: 'term', title: 'x', date: '2026-02-30' }, /date does not exist/],
    [{ kind: 'term', title: 'x', textbookId: 3 }, /term cannot have a textbook/],
    [{ kind: 'term', title: 'x', location: 'p. 3' }, /term cannot have a location/],
    [{ kind: 'textbook', title: 'x', textbookId: 0 }, /textbook ID is invalid/],
    [{ kind: 'textbook', title: 'x', location: 'a'.repeat(201) }, /location must be at most 200/],
    [{ kind: 'term', title: 'x', relatedIds: 'a' }, /related entries must be a list/],
    [{ kind: 'term', title: 'x', relatedIds: [1.5] }, /related entry ID is invalid/],
    [
      { kind: 'term', title: 'x', relatedIds: Array.from({ length: 51 }, (_, i) => i + 1) },
      /at most 50 related entries/,
    ],
  ];
  await withApi(untouchedPool, async (call) => {
    for (const [body, message] of cases) {
      const created = await call('/api/glossary', { method: 'POST', body });
      assert.equal(created.status, 400, JSON.stringify(body).slice(0, 80));
      assert.match(String(created.data['error']), message);
    }
    const replaced = await call('/api/glossary/1', { method: 'PUT', body: { title: 'x' } });
    assert.equal(replaced.status, 400);
    assert.equal((await call('/api/glossary/abc')).status, 400);
    assert.equal((await call('/api/glossary/abc', { method: 'DELETE' })).status, 400);
  });
});

test('invalid glossary list queries are rejected', async () => {
  const cases: [string, RegExp][] = [
    ['kind=note', /kind must be term or textbook/],
    ['sort=random', /sort must be newest, oldest, title or updated/],
    ['limit=0', /limit must be at least 1/],
    ['limit=501', /limit must be at most 500/],
    ['textbookId=x', /textbook ID is invalid/],
    ['from=2026-1-1', /start date must be in YYYY-MM-DD format/],
    ['from=2026-05-02&to=2026-05-01', /end date must be on or after/],
    [`q=${'a'.repeat(101)}`, /search text must be at most 100/],
  ];
  await withApi(untouchedPool, async (call) => {
    for (const [query, message] of cases) {
      const answer = await call(`/api/glossary?${query}`);
      assert.equal(answer.status, 400, query);
      assert.match(String(answer.data['error']), message);
    }
  });
});

test('valid input is trimmed and gets defaults', () => {
  const entry = glossaryInput.parse({
    kind: 'textbook',
    title: '  Eigenvalue ',
    location: ' ch. 2 ',
    relatedIds: [3, 3, 4],
  });
  assert.deepEqual(entry, {
    kind: 'textbook',
    title: 'Eigenvalue',
    description: '',
    textbookId: null,
    location: 'ch. 2',
    relatedIds: [3, 4],
  });
  const query = glossaryListQuery.parse({});
  assert.equal(query.sort, 'newest');
  assert.equal(query.limit, 50);
  assert.equal(query.offset, 0);
  assert.equal(glossaryListQuery.safeParse({ offset: '-1' }).success, false);
});
