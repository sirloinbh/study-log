import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatTodaySummary } from '../src/today-summary.js';

test('today_summary: nothing recorded', () => {
  const s = formatTodaySummary('2026-12-03', { sessions: 0, minutes: 0 });
  assert.deepEqual(s, {
    date: '2026-12-03',
    headline: 'Nothing recorded today',
    items: [],
    empty: true,
    path: '/',
  });
});

test('today_summary: two sessions', () => {
  const s = formatTodaySummary('2026-12-03', { sessions: 2, minutes: 135 });
  assert.equal(s.headline, '2 study sessions recorded');
  assert.deepEqual(s.items, [{ label: 'Studied', value: '2 h 15 min' }]);
  assert.equal(s.empty, false);
});
