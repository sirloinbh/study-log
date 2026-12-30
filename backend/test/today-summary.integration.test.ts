import assert from 'node:assert/strict';
import { test } from 'node:test';

import { todaySummary } from '../src/today-summary.js';
import { isolatedPool, withApi } from './helpers.js';

const url = process.env['TEST_DATABASE_URL'];

// #783: the home screen counts the sessions the goal card counts. Skipped (not passed) without a test DB.
test('today_summary counts every session that is not planned', { skip: !url }, async (t) => {
  const pool = await isolatedPool(url, t);
  const add = (date: string, start: string, minutes: number, status: string) =>
    pool.query(
      `INSERT INTO study_logs (study_date, start_time, end_time, duration_minutes, memo, status)
       VALUES ($1, $2::time, $2::time + $3 * interval '1 minute', $3, '', $4)`,
      [date, start, minutes, status],
    );
  const goalMinutes = async (today: string) => {
    let minutes: unknown;
    await withApi(
      pool,
      async (call) => {
        minutes = (await call('/api/stats/goal')).data['studiedMinutes'];
      },
      { today: () => today },
    );
    return minutes;
  };

  await add('2098-07-01', '08:00', 60, 'planned');
  const planned = await todaySummary(pool, '2098-07-01');
  assert.equal(planned.empty, true);
  assert.equal(planned.headline, 'Nothing recorded today');

  for (const [date, status] of [
    ['2098-07-02', 'in_progress'],
    ['2098-07-03', 'stopped'],
  ] as const) {
    await add(date, '09:00', 25, status);
    const summary = await todaySummary(pool, date);
    assert.equal(summary.empty, false, status);
    assert.equal(summary.headline, '1 study session recorded');
    assert.deepEqual(summary.items, [{ label: 'Studied', value: '0 h 25 min' }]);
    assert.equal(await goalMinutes(date), 25, 'the same minutes as the goal card');
  }

  await add('2098-07-03', '08:00', 60, 'planned');
  await add('2098-07-03', '10:00', 50, 'done');
  const mixed = await todaySummary(pool, '2098-07-03');
  assert.equal(mixed.headline, '2 study sessions recorded');
  assert.deepEqual(mixed.items, [{ label: 'Studied', value: '1 h 15 min' }]);
  assert.equal(await goalMinutes('2098-07-03'), 75);
});
