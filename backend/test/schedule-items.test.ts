import assert from 'node:assert/strict';
import { test } from 'node:test';

import { scheduleRange, toScheduleItems } from '../src/schedule-items.js';

test('schedule_items: maps every source to the shared shape in date order', () => {
  const items = toScheduleItems({
    items: [
      { id: 7, date: '2026-12-24', minutes: 90, title: 'SQL book', done: false },
      { id: 8, date: '2026-12-22', minutes: 60, title: 'SQL book', done: true },
    ],
    reviews: [{ id: 3, date: '2026-12-23', round: 2, title: 'Chapter 3', done: false }],
    exercises: [
      {
        id: 5,
        date: '2026-12-24',
        step: 1,
        number: '12',
        textbook: 'Algorithms',
        chapter: 'Graphs',
      },
      { id: 6, date: '2026-12-25', step: 2, number: '', textbook: 'Algorithms', chapter: 'Trees' },
    ],
  });
  assert.deepEqual(
    items.map((i) => [i.id, i.start, i.title, i.minutes, i.status, i.path]),
    [
      ['schedule-item-8', '2026-12-22', 'SQL book', 60, 'done', '/schedules'],
      ['review-3', '2026-12-23', 'Review 2/5: Chapter 3', null, 'planned', '/reviews'],
      ['schedule-item-7', '2026-12-24', 'SQL book', 90, 'planned', '/schedules'],
      [
        'exercise-review-5',
        '2026-12-24',
        'Exercise review 1/4: Algorithms, Graphs #12',
        null,
        'planned',
        '/reviews',
      ],
      [
        'exercise-review-6',
        '2026-12-25',
        'Exercise review 2/4: Algorithms, Trees',
        null,
        'planned',
        '/reviews',
      ],
    ],
  );
  assert.ok(items.every((i) => i.kind === 'study' && i.fixed === false));
});

test('schedule_items: cuts titles to 60 characters and the list to 200 items', () => {
  const long = 'x'.repeat(80);
  const many = Array.from({ length: 250 }, (_, n) => ({
    id: n + 1,
    date: '2026-12-22',
    minutes: 30,
    title: long,
    done: false,
  }));
  const items = toScheduleItems({ items: many, reviews: [], exercises: [] });
  assert.equal(items.length, 200);
  assert.equal(items[0]?.title.length, 60);
  assert.ok(items[0]?.title.endsWith('…'));
});

test('schedule_items: the range is valid dates, in order, at most 62 days', () => {
  assert.equal(scheduleRange.safeParse({ from: '2026-12-01', to: '2027-01-31' }).success, true);
  assert.equal(scheduleRange.safeParse({ from: '2026-12-01', to: '2027-02-01' }).success, false);
  assert.equal(scheduleRange.safeParse({ from: '2026-12-10', to: '2026-12-09' }).success, false);
  assert.equal(scheduleRange.safeParse({ from: '2026-02-30', to: '2026-03-01' }).success, false);
  assert.equal(scheduleRange.safeParse({ from: '2026-12-01' }).success, false);
});
