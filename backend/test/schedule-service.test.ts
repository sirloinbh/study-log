import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  chaptersInRange,
  completeDay,
  createDateError,
  createSchedule,
  maxMoveDays,
  moveDay,
  reopenDay,
} from '../src/schedules/service.js';

type Call = { sql: string; values: unknown[] };

// A client that records its queries and answers each from `answer`.
function fakeClient(
  answer: (sql: string, values: unknown[]) => { rows?: unknown[]; rowCount?: number } = () => ({}),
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

const open = { date: '2026-12-10', completedOn: null };
const done = { date: '2026-12-10', completedOn: '2026-12-09' };
const move = (date: string, withLater = false) => ({ date, withLater });

test('a schedule cannot start in the past or end after next year', () => {
  assert.equal(
    createDateError({ startDate: '2026-12-02', endDate: '2026-12-31' }, '2026-12-03'),
    'The start date must be today or later',
  );
  assert.equal(
    createDateError({ startDate: '2026-12-03', endDate: '2028-01-01' }, '2026-12-03'),
    'The end date can be at most the end of next year',
  );
  assert.equal(
    createDateError({ startDate: '2026-12-03', endDate: '2027-12-31' }, '2026-12-03'),
    undefined,
  );
});

test('completing a completed day and reopening an open day are 409 and change nothing', async () => {
  const completing = fakeClient();
  assert.equal((await completeDay(completing.client, 1, done, '2026-12-10'))?.status, 409);
  assert.equal(completing.calls.length, 0);
  const reopening = fakeClient();
  assert.equal((await reopenDay(reopening.client, 1, open, '2026-12-10'))?.status, 409);
  assert.equal(reopening.calls.length, 0);
});

test('completing an open day and reopening a completed one each run one update', async () => {
  const completing = fakeClient();
  assert.equal(await completeDay(completing.client, 1, open, '2026-12-10'), undefined);
  assert.deepEqual(completing.calls[0]!.values, [1, '2026-12-10']);
  const reopening = fakeClient();
  assert.equal(await reopenDay(reopening.client, 1, done, '2026-12-10'), undefined);
  assert.equal(reopening.calls.length, 1);
});

test('moving refuses a completed day, a past date and a date too far away', async () => {
  const { client, calls } = fakeClient();
  assert.equal((await moveDay(client, 1, done, '2026-12-03', move('2026-12-12')))?.status, 409);
  assert.equal((await moveDay(client, 1, open, '2026-12-03', move('2026-12-02')))?.status, 400);
  assert.equal((await moveDay(client, 1, open, '2026-12-03', move('2029-01-01')))?.status, 400);
  assert.equal(calls.length, 0);
  assert.ok(maxMoveDays > 365);
});

test('moving one day updates only that day, and moving with later days checks how far the last goes', async () => {
  const one = fakeClient();
  assert.equal(await moveDay(one.client, 1, open, '2026-12-03', move('2026-12-12')), undefined);
  assert.equal(one.calls.length, 1);
  assert.deepEqual(one.calls[0]!.values, [1, '2026-12-12']);

  const far = fakeClient(() => ({ rows: [{ last: '2029-06-01' }] }));
  const refused = await moveDay(far.client, 1, open, '2026-12-03', move('2026-12-12', true));
  assert.equal(refused?.status, 400);
  assert.equal(far.calls.length, 1);

  const near = fakeClient(() => ({ rows: [{ last: '2027-03-01' }] }));
  assert.equal(
    await moveDay(near.client, 1, open, '2026-12-03', move('2026-12-12', true)),
    undefined,
  );
  assert.equal(near.calls.length, 2);
});

test('a chapter range is found in book order, or says why not', async () => {
  const book = (ids: number[], exists = true) =>
    fakeClient((sql) =>
      sql.includes('FROM textbooks')
        ? { rowCount: exists ? 1 : 0 }
        : { rows: ids.map((id) => ({ id })) },
    ).client;
  const range = (from: number | null, to: number | null) => ({
    textbookId: 1,
    fromContentId: from,
    toContentId: to,
  });
  assert.deepEqual(await chaptersInRange(book([5, 6, 7]), range(null, null)), { ids: [5, 6, 7] });
  assert.deepEqual(await chaptersInRange(book([5, 6, 7]), range(6, 7)), { ids: [6, 7] });
  assert.deepEqual(await chaptersInRange(book([5, 6, 7]), range(7, 5)), {
    error: 'The last chapter must come after the first chapter',
  });
  assert.deepEqual(await chaptersInRange(book([5, 6, 7]), range(9, null)), {
    error: 'Chapter not found',
  });
  assert.deepEqual(await chaptersInRange(book([]), range(null, null)), {
    error: 'The contents have no chapters, so a chapter schedule cannot be made',
  });
  assert.deepEqual(await chaptersInRange(book([], false), range(null, null)), {
    error: 'Textbook not found',
  });
});

test('creating a time-only schedule inserts the schedule and its days and audits once', async () => {
  const audited: number[] = [];
  const { client, calls } = fakeClient((sql) => {
    if (sql.includes('INSERT INTO schedules')) return { rows: [{ id: 42 }] };
    if (sql.includes('INSERT INTO schedule_items'))
      return { rows: [{ id: 1, date: '2026-12-03' }] };
    return {};
  });
  const input = {
    title: 't',
    startDate: '2026-12-03',
    endDate: '2026-12-03',
    weekdayMinutes: 60,
    restDayMinutes: 0,
  } as never;
  const reply = await createSchedule(
    client,
    input,
    [{ date: '2026-12-03', targetMinutes: 60 }],
    async (id) => {
      audited.push(id);
    },
  );
  assert.equal(reply.status, 201);
  assert.deepEqual(audited, [42]);
  assert.equal(
    calls.some((call) => call.sql.includes('schedule_item_contents')),
    false,
  );
});

test('creating a chapter schedule that no longer works under the lock is a 400 and inserts nothing', async () => {
  const { client, calls } = fakeClient((sql) =>
    sql.includes('FROM textbooks WHERE') && !sql.includes('FOR SHARE') ? { rowCount: 0 } : {},
  );
  const input = {
    title: 't',
    startDate: '2026-12-03',
    endDate: '2026-12-03',
    weekdayMinutes: 60,
    restDayMinutes: 0,
    chapters: { textbookId: 1, fromContentId: null, toContentId: null },
  } as never;
  const reply = await createSchedule(
    client,
    input,
    [{ date: '2026-12-03', targetMinutes: 60 }],
    async () => {},
  );
  assert.equal(reply.status, 400);
  assert.equal(
    calls.some((call) => call.sql.includes('INSERT')),
    false,
  );
});
