import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Pool } from 'pg';

import { operations } from '../src/openapi.js';
import { withApi } from './helpers.js';
import { expectResponse } from './standard/response.js';

const url = process.env['TEST_DATABASE_URL'];

type Entry = {
  id: number;
  kind: string;
  title: string;
  description: string;
  date: string;
  textbookId: number | null;
  textbookTitle: string | null;
  location: string;
  related: { id: number; kind: string; title: string }[];
};

// #722. Needs a test DB with database/migrations applied; skipped without it. The test DB is shared with other files, so
// every title carries a mark unique to this run and every list is narrowed to it with q.
test(
  'glossary entries: CRUD, search, filters, sort, related links both ways and deletes, against the real database',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    const mark = `glz${process.pid}x${Date.now()}`;
    const cleanup = async () => {
      await pool.query('DELETE FROM glossary_entries WHERE title LIKE $1', [`%${mark}%`]);
      await pool.query('DELETE FROM textbooks WHERE title LIKE $1', [`%${mark}%`]);
    };
    await cleanup();
    t.after(async () => {
      await cleanup();
      await pool.end();
    });

    await withApi(
      pool,
      async (call) => {
        const add = async (body: Record<string, unknown>) => {
          const answer = await call('/api/glossary', { method: 'POST', body });
          expectResponse(operations, 'POST /api/glossary', answer);
          assert.equal(answer.status, 201, JSON.stringify(answer.data));
          return answer.data['entry'] as Entry;
        };
        const ids = async (query: string) => {
          const answer = await call(`/api/glossary?q=${mark}${query}`);
          expectResponse(operations, 'GET /api/glossary', answer);
          return (answer.data['entries'] as Entry[]).map((e) => e.id);
        };

        const book = await call('/api/textbooks', {
          method: 'POST',
          body: { title: `Book ${mark}` },
        });
        assert.equal(book.status, 201, JSON.stringify(book.data));
        const bookId = (book.data['textbook'] as { id: number }).id;

        const term = await add({
          kind: 'term',
          title: `  Pivot ${mark} `,
          description: 'Entry used to eliminate\n```sql\nSELECT 1;\n```',
          date: '2026-03-10',
        });
        assert.equal(term.title, `Pivot ${mark}`);
        assert.equal(term.kind, 'term');
        assert.equal(term.textbookId, null);
        assert.equal(term.location, '');
        assert.deepEqual(term.related, []);

        const note = await add({
          kind: 'textbook',
          title: `Rank ${mark}`,
          description: 'Number of independent columns',
          date: '2026-03-12',
          textbookId: bookId,
          location: 'ch. 3',
          relatedIds: [term.id],
        });
        assert.equal(note.textbookTitle, `Book ${mark}`);
        assert.equal(note.location, 'ch. 3');
        assert.deepEqual(note.related, [{ id: term.id, kind: 'term', title: term.title }]);
        // The date defaults to the service's today.
        const defaulted = await add({ kind: 'term', title: `Basis ${mark}` });
        assert.equal(defaulted.date, '2026-03-20');

        // Related works both ways: the term shows the note without being edited.
        const fetched = await call(`/api/glossary/${term.id}`);
        expectResponse(operations, 'GET /api/glossary/:id', fetched);
        assert.deepEqual((fetched.data['entry'] as Entry).related, [
          { id: note.id, kind: 'textbook', title: note.title },
        ]);

        // Search: every word, in the title, description or location, ignoring case.
        assert.deepEqual(await ids('+PIVOT'), [term.id]);
        assert.deepEqual(await ids('+independent+COLUMNS'), [note.id]);
        assert.deepEqual(await ids('+ch.+3'), [note.id]);
        assert.deepEqual(await ids('+independent+pivot'), []);
        // % is a plain character in a search.
        assert.deepEqual(await ids('+%25'), []);

        // Filters and sort.
        assert.deepEqual(await ids('&kind=textbook'), [note.id]);
        assert.deepEqual(await ids(`&textbookId=${bookId}`), [note.id]);
        assert.deepEqual(await ids('&from=2026-03-11&to=2026-03-12'), [note.id]);
        assert.deepEqual(await ids('&from=2026-03-01&to=2026-03-10'), [term.id]);
        assert.deepEqual(await ids('&from=2026-03-01&to=2026-03-12'), [note.id, term.id]);
        assert.deepEqual(await ids('&from=2026-03-01&to=2026-03-12&sort=oldest'), [
          term.id,
          note.id,
        ]);
        assert.deepEqual(await ids('&sort=title'), [defaulted.id, term.id, note.id]);
        const limited = await call(`/api/glossary?q=${mark}&limit=1`);
        assert.equal((limited.data['entries'] as Entry[]).length, 1);
        assert.equal(limited.data['total'], 3, 'total counts the matches before the limit');
        assert.deepEqual(await ids('&sort=title&limit=1&offset=1'), [term.id]);
        const past = await call(`/api/glossary?q=${mark}&offset=3`);
        assert.deepEqual(
          past.data,
          { entries: [], total: 3 },
          'a page past the end keeps the total',
        );

        // Options by title.
        const options = await call('/api/glossary/options');
        expectResponse(operations, 'GET /api/glossary/options', options);
        const mine = (options.data['options'] as { id: number }[]).filter((o) =>
          [term.id, note.id, defaulted.id].includes(o.id),
        );
        assert.deepEqual(
          mine.map((o) => o.id),
          [defaulted.id, term.id, note.id],
        );

        // Replace: edits the fields and swaps the links.
        const replaced = await call(`/api/glossary/${note.id}`, {
          method: 'PUT',
          body: {
            kind: 'textbook',
            title: `Rank ${mark} v2`,
            date: '2026-03-12',
            textbookId: bookId,
            location: 'ch. 4',
            relatedIds: [defaulted.id],
          },
        });
        expectResponse(operations, 'PUT /api/glossary/:id', replaced);
        assert.equal(replaced.status, 200);
        const after = replaced.data['entry'] as Entry;
        assert.equal(after.title, `Rank ${mark} v2`);
        assert.equal(after.description, '');
        assert.deepEqual(
          after.related.map((r) => r.id),
          [defaulted.id],
        );
        const termAfter = (await call(`/api/glossary/${term.id}`)).data['entry'] as Entry;
        assert.deepEqual(termAfter.related, [], 'the old link is gone from the other side');

        // Rules.
        const bad = async (body: Record<string, unknown>, message: RegExp) => {
          const answer = await call('/api/glossary', { method: 'POST', body });
          expectResponse(operations, 'POST /api/glossary', answer);
          assert.equal(answer.status, 400);
          assert.match(String(answer.data['error']), message);
        };
        await bad(
          { kind: 'textbook', title: 'x', textbookId: 999999999 },
          /textbook was not found/,
        );
        await bad(
          { kind: 'term', title: 'x', relatedIds: [999999999] },
          /related entry was not found/,
        );
        const self = await call(`/api/glossary/${term.id}`, {
          method: 'PUT',
          body: { kind: 'term', title: term.title, relatedIds: [term.id] },
        });
        assert.equal(self.status, 400);
        assert.match(String(self.data['error']), /related to itself/);
        const missing = await call('/api/glossary/999999999', {
          method: 'PUT',
          body: { kind: 'term', title: 'x' },
        });
        expectResponse(operations, 'PUT /api/glossary/:id', missing);
        assert.equal(missing.status, 404);
        expectResponse(operations, 'GET /api/glossary/:id', await call('/api/glossary/999999999'));

        // Deleting a textbook keeps the note, without the link.
        assert.equal((await call(`/api/textbooks/${bookId}`, { method: 'DELETE' })).status, 204);
        const orphan = (await call(`/api/glossary/${note.id}`)).data['entry'] as Entry;
        assert.equal(orphan.textbookId, null);
        assert.equal(orphan.textbookTitle, null);
        assert.equal(orphan.location, 'ch. 4');

        // Deleting an entry drops its links and keeps the related entries.
        const removed = await call(`/api/glossary/${note.id}`, { method: 'DELETE' });
        expectResponse(operations, 'DELETE /api/glossary/:id', removed);
        assert.equal(removed.status, 204);
        assert.equal((await call(`/api/glossary/${note.id}`)).status, 404);
        const kept = (await call(`/api/glossary/${defaulted.id}`)).data['entry'] as Entry;
        assert.deepEqual(kept.related, []);
        const again = await call(`/api/glossary/${note.id}`, { method: 'DELETE' });
        expectResponse(operations, 'DELETE /api/glossary/:id', again);
        assert.equal(again.status, 404);
      },
      { today: () => '2026-03-20' },
    );
  },
);
