import assert from 'node:assert/strict';
import { test } from 'node:test';

import { saveAnswers, saveBulk } from '../src/exercises/service.js';

type Call = { sql: string; values: unknown[] };

// A client that records its queries and answers each from `answer`.
function fakeClient(
  answer: (sql: string, values: unknown[]) => { rows?: unknown[]; rowCount?: number },
) {
  const calls: Call[] = [];
  const client = {
    query: async (sql: string, values: unknown[] = []) => {
      calls.push({ sql, values });
      const { rows = [], rowCount = rows.length } = answer(sql, values);
      return { rows, rowCount };
    },
  };
  return { client: client as never, calls };
}

const exercise = (number: string, answer: string | null) => ({
  number,
  body: `Problem ${number}`,
  important: false,
  answer,
});

test('saving in bulk locks the chapter, inserts each problem and only the answers that exist', async () => {
  let nextId = 100;
  const { client, calls } = fakeClient((sql) => {
    if (sql.includes('FROM textbook_contents')) return { rowCount: 1 };
    if (sql.includes('INSERT INTO exercises ')) return { rows: [{ id: nextId++ }] };
    return {};
  });
  const reply = await saveBulk(client, 5, 9, [exercise('1', 'A one'), exercise('2', null)]);
  assert.equal(reply.status, 201);
  assert.match(calls[0]!.sql, /FOR SHARE/);
  const answers = calls.filter((call) => call.sql.includes('INSERT INTO exercise_answers'));
  assert.deepEqual(
    answers.map((call) => call.values),
    [[100, 'A one']],
  );
  assert.equal(calls.filter((call) => call.sql.includes('INSERT INTO exercises ')).length, 2);
});

test('saving in bulk into a missing chapter is a 404 and inserts nothing', async () => {
  const { client, calls } = fakeClient(() => ({ rowCount: 0 }));
  const reply = await saveBulk(client, 5, 9, [exercise('1', null)]);
  assert.equal(reply.status, 404);
  assert.equal(calls.length, 1);
});

test('saving answers upserts them in one statement when every exercise is in the chapter', async () => {
  const { client, calls } = fakeClient((sql) => {
    if (sql.includes('FROM textbook_contents')) return { rowCount: 1 };
    if (sql.includes('FOR UPDATE')) return { rows: [{ id: 1 }, { id: 2 }] };
    return {};
  });
  const reply = await saveAnswers(client, 5, 9, [
    { exerciseId: 1, body: 'a' },
    { exerciseId: 2, body: 'b' },
  ]);
  assert.deepEqual(reply, { status: 200, body: { saved: 2 } });
  const upsert = calls.find((call) => call.sql.includes('ON CONFLICT (exercise_id)'));
  assert.deepEqual(upsert?.values, [
    [1, 2],
    ['a', 'b'],
  ]);
});

test('saving answers for an exercise that left the chapter is a 400 and writes nothing', async () => {
  const { client, calls } = fakeClient((sql) => {
    if (sql.includes('FROM textbook_contents')) return { rowCount: 1 };
    if (sql.includes('FOR UPDATE')) return { rows: [{ id: 1 }] };
    return {};
  });
  const reply = await saveAnswers(client, 5, 9, [
    { exerciseId: 1, body: 'a' },
    { exerciseId: 2, body: 'b' },
  ]);
  assert.equal(reply.status, 400);
  assert.equal(
    calls.some((call) => call.sql.includes('ON CONFLICT')),
    false,
  );
});
