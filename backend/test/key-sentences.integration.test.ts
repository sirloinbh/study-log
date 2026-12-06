import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Pool } from 'pg';

import {
  KeySentenceError,
  type KeySentenceFinder,
  type KeySentenceSource,
  maxPastedChars,
} from '../src/key-sentences.js';
import { operations } from '../src/openapi.js';
import { withApi } from './helpers.js';
import { expectResponse } from './standard/response.js';

const url = process.env['TEST_DATABASE_URL'];
const app = { 'x-requested-with': 'study-log' };
const pdf = Buffer.from('%PDF-1.7\nA vector space is a set.');
const file = (bytes: Buffer) => {
  const data = new FormData();
  data.append('file', new Blob([new Uint8Array(bytes)]), 'page.pdf');
  return data;
};
const pasted = (text: string) => {
  const data = new FormData();
  data.append('text', text);
  return data;
};

// Requires a dedicated test DB with database/migrations applied. Skipped (not passed) without it.
test(
  'a section is read for its important sentences without saving anything (#552)',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    const prefix = '[통합테스트 핵심문장]';
    const cleanup = () => pool.query('DELETE FROM textbooks WHERE title LIKE $1', [`${prefix}%`]);
    await cleanup();
    t.after(async () => {
      await cleanup();
      await pool.end();
    });
    const asked: KeySentenceSource[] = [];
    let answer: () => ReturnType<KeySentenceFinder> = async () => ({
      sentences: [{ kind: 'definition', text: 'A vector space is a set.' }],
      model: 'claude-sonnet-5-5',
    });
    const finder: KeySentenceFinder = (source) => {
      asked.push(source);
      return answer();
    };

    await withApi(
      pool,
      async (call) => {
        const book = (
          await call('/api/textbooks', { method: 'POST', body: { title: `${prefix} 선형대수` } })
        ).data['textbook'] as { id: number };
        const section = (
          (
            await call(`/api/textbooks/${book.id}/contents`, {
              method: 'POST',
              body: { number: '2.1', title: 'Vector spaces' },
            })
          ).data['content'] as { id: number }
        ).id;
        const base = `/api/textbooks/${book.id}/contents/${section}/key-sentences`;
        const read = (data: FormData, path = base, headers: Record<string, string> = app) =>
          call(path, { method: 'POST', form: data, headers });

        // Refused before any paid call: no app header, not multipart, no such section, nothing to read.
        assert.equal((await read(pasted('x'), base, {})).status, 403);
        assert.equal((await call(base, { method: 'POST', body: {}, headers: app })).status, 415);
        const missing = await read(
          pasted('x'),
          `/api/textbooks/${book.id}/contents/999999999/key-sentences`,
        );
        assert.deepEqual(
          [missing.status, missing.data],
          [404, { error: 'Contents entry not found' }],
        );
        assert.equal((await read(pasted('   '))).status, 400);
        assert.equal((await read(new FormData())).status, 400);
        assert.equal((await read(pasted('x'.repeat(maxPastedChars + 1)))).status, 400);
        assert.equal((await read(file(Buffer.from('plain text')))).status, 415);
        assert.equal(asked.length, 0);

        // Pasted text: the finder gets the text and the section name, and nothing is saved.
        const before = (await pool.query('SELECT count(*)::int AS n FROM audit_log')).rows[0].n;
        const text = await read(pasted(' A vector space is a set. '));
        expectResponse(
          operations,
          'POST /api/textbooks/:textbookId/contents/:contentId/key-sentences',
          text,
        );
        assert.equal(text.status, 200);
        assert.deepEqual(text.data, {
          sentences: [{ kind: 'definition', text: 'A vector space is a set.' }],
          model: 'claude-sonnet-5-5',
        });
        assert.deepEqual(asked[0]!.material, { text: 'A vector space is a set.' });
        assert.equal(asked[0]!.section, '2.1 Vector spaces');
        assert.ok(asked[0]!.requestId, 'the request ID reaches the finder for the usage log');

        // A file goes the same way; its bytes reach the finder.
        assert.equal((await read(file(pdf))).status, 200);
        const material = asked[1]!.material;
        assert.ok('bytes' in material && material.type === 'application/pdf');
        assert.deepEqual(material.bytes, pdf);
        assert.equal(
          (await pool.query('SELECT count(*)::int AS n FROM audit_log')).rows[0].n,
          before,
        );

        // A failed reading answers with its status and message.
        answer = async () => {
          throw new KeySentenceError(504, 'The service took too long');
        };
        const slow = await read(pasted('x'));
        assert.deepEqual([slow.status, slow.data], [504, { error: 'The service took too long' }]);

        // A section being read refuses a second request instead of paying twice.
        let release: () => void = () => {};
        answer = () =>
          new Promise((resolve) => {
            release = () => resolve({ sentences: [], model: 'm' });
          });
        const first = read(pasted('x'));
        await new Promise((resolve) => setTimeout(resolve, 100));
        const second = await read(pasted('y'));
        assert.deepEqual(
          [second.status, second.data],
          [409, { error: 'This section is already being read' }],
        );
        release();
        assert.equal((await first).status, 200);
      },
      { keySentenceFinder: finder },
    );
  },
);
