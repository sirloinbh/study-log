import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Pool } from 'pg';

import { wordPatterns } from '../src/content-search.js';
import { withApi } from './helpers.js';

// #514: the search endpoint refuses a bad query before any database use, escapes the words, and maps the rows.
function untouchedPool() {
  const fail = () => {
    throw new Error('The database must not be used for invalid input');
  };
  return { query: fail, connect: fail } as unknown as Pool;
}

const message = 'Search term must be 1 to 100 characters';
const refused: { name: string; query: string; error: string }[] = [
  { name: 'a missing term', query: '', error: message },
  { name: 'a blank term', query: 'q=%20%20', error: message },
  { name: 'a term over 100 characters', query: `q=${'a'.repeat(101)}`, error: message },
  { name: 'two terms', query: 'q=a&q=b', error: message },
  {
    name: 'a NUL character',
    query: 'q=a%00b',
    error: 'Search term contains a character that is not allowed',
  },
  {
    name: 'an unknown filter',
    query: 'q=a&limit=5',
    error: 'The search request contains an unknown filter',
  },
];

for (const { name, query, error } of refused) {
  test(`the search refuses ${name}`, async () => {
    await withApi(untouchedPool(), async (call) => {
      const { status, data } = await call(`/api/search?${query}`);
      assert.equal(status, 400);
      assert.equal(data['error'], error);
    });
  });
}

test('every word becomes one pattern, and % _ and backslash match literally', () => {
  assert.deepEqual(wordPatterns('  algebra  100%_a\\b '), ['%algebra%', '%100\\%\\_a\\\\b%']);
});

test('the search asks for the word patterns and answers { results } of content records', async () => {
  const asked: { text: string; params: unknown[] }[] = [];
  const pool = {
    query: (text: string, params: unknown[]) => {
      asked.push({ text, params });
      return Promise.resolve({
        rows: [
          {
            title: 'Linear algebra',
            path: '/textbooks',
            params: { book: 3 },
            snippet: 'Textbook · Strang',
          },
          {
            title: 'x'.repeat(100),
            path: '/',
            params: { edit: 7 },
            snippet: 'Study log · 2026-11-10 · done',
          },
          {
            title: 'A+B & C',
            path: '/coding',
            params: { q: 'A+B & C' },
            snippet: 'Coding problem',
          },
        ],
      });
    },
  } as unknown as Pool;
  await withApi(pool, async (call) => {
    const { status, data } = await call('/api/search?q=%20Linear%20algebra%20');
    assert.equal(status, 200);
    assert.deepEqual(asked[0]?.params, [['%Linear%', '%algebra%']]);
    assert.match(asked[0]?.text ?? '', /LIMIT 20/);
    assert.deepEqual(data['results'], [
      {
        title: 'Linear algebra',
        href: '/textbooks?book=3',
        kind: 'content',
        snippet: 'Textbook · Strang',
      },
      {
        title: `${'x'.repeat(79)}…`,
        href: '/?edit=7',
        kind: 'content',
        snippet: 'Study log · 2026-11-10 · done',
      },
      {
        title: 'A+B & C',
        href: '/coding?q=A%2BB+%26+C',
        kind: 'content',
        snippet: 'Coding problem',
      },
    ]);
  });
});
