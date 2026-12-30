import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pickProblem, workingDay } from '../src/coding-daily-problem.js';

const item = (key: string, solved = false, targetDate: string | null = null) => ({
  key,
  targetDate,
  solvedDate: solved ? '2026-12-01' : null,
});

test('working days count Monday to Friday, and the weekend belongs to Friday', () => {
  const days = ['2026-12-28', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2026-12-25'];
  assert.deepEqual(days.map(workingDay), [0, 4, 4, 4, 5, -1]);
});

test('each working day goes one step along the list, past solved problems and around its end', () => {
  const items = [item('a'), item('b'), item('c', true), item('d')];
  const pick = (date: string) => pickProblem(items, date)?.key;
  assert.deepEqual(
    ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'].map(pick),
    ['a', 'b', 'd', 'd', 'a'],
  );
  assert.equal(pick('2026-12-25'), 'd');
  // Solving the problem of the day does not make the next day skip one.
  items[0] = item('a', true);
  assert.equal(pick('2026-12-29'), 'b');
});

test('a target date that has come goes first, the earliest one, unless it is solved', () => {
  const items = [
    item('a'),
    item('b', false, '2026-12-28'),
    item('c', false, '2026-12-20'),
    item('d', true, '2026-12-01'),
    item('e', false, '2027-02-01'),
  ];
  assert.equal(pickProblem(items, '2026-12-28')?.key, 'c');
  assert.equal(pickProblem(items, '2026-12-01')?.key, 'b');
});

test('an empty list and a list with only solved problems give nothing', () => {
  assert.equal(pickProblem([], '2026-12-28'), undefined);
  assert.equal(pickProblem([item('a', true)], '2026-12-28'), undefined);
});
