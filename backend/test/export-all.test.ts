import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  exportedTables,
  exportFileSchema,
  notExportedTables,
  streamExport,
} from '../src/export-all.js';

const migrationsDir = fileURLToPath(new URL('../../database/migrations/', import.meta.url));

// The tables the migrations leave behind: every CREATE TABLE, minus every DROP TABLE, in file
// order. `schema_migrations` is created by the migration runner itself.
async function tablesFromMigrations() {
  const tables = new Set<string>(['schema_migrations']);
  const names = (await readdir(migrationsDir)).filter((name) => name.endsWith('.sql')).sort();
  for (const name of names) {
    const sql = (await readFile(`${migrationsDir}${name}`, 'utf8')).replace(/--.*$/gm, '');
    for (const m of sql.matchAll(/\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?"?(\w+)"?/gi)) {
      tables.add(m[1]!);
    }
    for (const m of sql.matchAll(/\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?"?(\w+)"?/gi)) {
      tables.delete(m[1]!);
    }
    for (const m of sql.matchAll(
      /\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?"?(\w+)"?\s+RENAME\s+TO\s+"?(\w+)"?/gi,
    )) {
      tables.delete(m[1]!);
      tables.add(m[2]!);
    }
  }
  return tables;
}

test('every table a migration creates is exported or left out on purpose', async () => {
  const live = await tablesFromMigrations();
  const exported = new Set<string>(exportedTables);
  const skipped = new Set(Object.keys(notExportedTables));
  for (const table of live) {
    assert.ok(
      exported.has(table) || skipped.has(table),
      `Table "${table}" is not in the full export. Add it to exportedTables in backend/src/export-all.ts, or to notExportedTables with a reason.`,
    );
  }
  for (const table of [...exported, ...skipped]) {
    assert.ok(live.has(table), `"${table}" is listed in the export but no migration creates it`);
  }
  for (const table of exported) {
    assert.ok(!skipped.has(table), `"${table}" is both exported and left out`);
  }
  assert.equal(exported.size, exportedTables.length, 'exportedTables has a duplicate');
});

test('the file schema needs the version, the time and every table', () => {
  const tables = Object.fromEntries(exportedTables.map((name) => [name, []]));
  const file = { schemaVersion: 1, exportedAt: '2026-12-03T00:00:00.000Z', tables };
  assert.ok(exportFileSchema.safeParse(file).success);
  assert.ok(!exportFileSchema.safeParse({ ...file, schemaVersion: 2 }).success);
  const { textbooks: _left, ...missing } = tables;
  assert.ok(!exportFileSchema.safeParse({ ...file, tables: missing }).success);
  assert.ok(
    !exportFileSchema.safeParse({ ...file, tables: { ...tables, textbooks: [1] } }).success,
  );
});

test('the stream is valid JSON in batches, one snapshot, and cuts the connection on a failure', async () => {
  const run = async (failOn?: string) => {
    const sent: string[] = [];
    const queries: string[] = [];
    let destroyed = false;
    let released = false;
    let table = '';
    let fetched = 0;
    const client = {
      query: async (sql: string) => {
        queries.push(sql);
        const declared = /FROM "(\w+)" t/.exec(sql);
        if (declared) {
          table = declared[1]!;
          fetched = 0;
          if (table === failOn) throw new Error('boom');
        }
        if (sql.startsWith('FETCH')) {
          // textbooks has two batches, every other table is empty.
          fetched += 1;
          if (table === 'textbooks' && fetched <= 2) return { rows: [{ row: { id: fetched } }] };
        }
        return { rows: [] };
      },
      release: () => {
        released = true;
      },
    };
    const res = {
      headersSent: false,
      status() {
        return this;
      },
      set() {
        this.headersSent = true;
        return this;
      },
      on: () => res,
      write: (chunk: string) => (sent.push(chunk), true),
      end: () => undefined,
      destroy: () => {
        destroyed = true;
      },
    };
    const pool = { connect: async () => client };
    const attempt = streamExport(
      pool as never,
      res as never,
      new Date('2026-12-03T00:00:00Z'),
      '2026-12-03',
    );
    return { attempt, sent, queries, state: () => ({ destroyed, released }) };
  };

  const ok = await run();
  await ok.attempt;
  const file = JSON.parse(ok.sent.join(''));
  assert.ok(exportFileSchema.safeParse(file).success);
  assert.deepEqual(file.tables.textbooks, [{ id: 1 }, { id: 2 }]);
  assert.match(ok.queries[0]!, /REPEATABLE READ READ ONLY/);
  assert.equal(ok.queries.at(-1), 'ROLLBACK');
  assert.ok(ok.state().released);

  const bad = await run('study_logs');
  await bad.attempt;
  assert.ok(bad.state().destroyed, 'a half-written file must not look complete');
  assert.ok(bad.state().released);
});

test('a client that left before a write does not leave the export waiting or holding the connection', async () => {
  const queries: string[] = [];
  let released = false;
  const client = {
    query: async (sql: string) => {
      queries.push(sql);
      return { rows: [] };
    },
    release: () => {
      released = true;
    },
  };
  // The socket is gone: write() reports a full buffer and no drain or close event will come.
  const res = Object.assign(new EventEmitter(), {
    headersSent: false,
    destroyed: true,
    writableEnded: false,
    status() {
      return this;
    },
    set() {
      this.headersSent = true;
      return this;
    },
    write: () => false,
    end: () => undefined,
    destroy: () => undefined,
  });
  const pool = { connect: async () => client };
  const timeout = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('streamExport is still waiting')), 2000).unref(),
  );
  await Promise.race([
    streamExport(pool as never, res as never, new Date('2026-12-03T00:00:00Z'), '2026-12-03'),
    timeout,
  ]);
  assert.equal(queries.at(-1), 'ROLLBACK');
  assert.ok(released);
});
