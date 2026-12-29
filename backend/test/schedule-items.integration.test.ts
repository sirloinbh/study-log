import assert from 'node:assert/strict';
import { test } from 'node:test';

import { scheduleItems } from '../src/schedule-items.js';
import { isolatedPool } from './helpers.js';

const url = process.env['TEST_DATABASE_URL'];

// #754: the tool reads the days as the catch-up would leave them, without writing. Requires a dedicated test DB.
test(
  'schedule_items: an overdue schedule is read as pushed to today',
  { skip: !url },
  async (t) => {
    const pool = await isolatedPool(url, t);
    const add = async (title: string, days: [date: string, completedOn: string | null][]) => {
      const { rows } = await pool.query<{ id: number }>(
        `INSERT INTO schedules (title, start_date, end_date, weekday_minutes, rest_day_minutes)
       VALUES ($1, '7004-03-01', '7004-03-31', 60, 60) RETURNING id`,
        [title],
      );
      for (const [date, completedOn] of days)
        await pool.query(
          `INSERT INTO schedule_items (schedule_id, item_date, original_date, target_minutes, completed_on)
         VALUES ($1, $2, $2, 60, $3)`,
          [rows[0]!.id, date, completedOn],
        );
    };
    await add('Behind', [
      ['7004-03-01', '7004-03-01'],
      ['7004-03-03', null],
      ['7004-03-06', null],
    ]);
    await add('On time', [['7004-03-06', null]]);
    const stored = () =>
      pool.query('SELECT id, item_date, updated_at FROM schedule_items ORDER BY id');
    const before = (await stored()).rows;
    const read = async (from: string, to: string) =>
      (await scheduleItems(pool, { from, to }, '7004-03-05')).items.map((item) => [
        item.title,
        item.start,
        item.status,
      ]);

    assert.deepEqual(await read('7004-03-01', '7004-03-31'), [
      ['Behind', '7004-03-01', 'done'],
      ['Behind', '7004-03-05', 'planned'],
      ['On time', '7004-03-06', 'planned'],
      ['Behind', '7004-03-08', 'planned'],
    ]);
    // The range is compared with the pushed dates, not the stored ones.
    assert.deepEqual(await read('7004-03-05', '7004-03-05'), [['Behind', '7004-03-05', 'planned']]);
    assert.deepEqual(await read('7004-03-02', '7004-03-04'), []);
    assert.deepEqual((await stored()).rows, before, 'reading changed nothing');
  },
);
