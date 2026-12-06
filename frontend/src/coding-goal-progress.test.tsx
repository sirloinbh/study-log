import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, test } from 'vitest';

import type { GoalItem, GoalListRow } from './coding';
import { CodingGoalDay } from './coding-goal-day';
import { CodingGoals } from './coding-goals';
import { CodingProblems } from './coding-problems';
import { type Answer, fakeApi, type Sent } from './test/fake-api';
import { render } from './test/render';

// jsdom has no ResizeObserver; the Radix controls measure themselves with one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const item = (n: number, extra: Partial<GoalItem> = {}): GoalItem => ({
  id: n,
  listId: 1,
  site: 'baekjoon',
  problemKey: String(1000 + n),
  title: `Problem ${n}`,
  group: '1단계',
  topic: n % 2 ? '입출력' : '수학',
  level: 1,
  targetDate: null,
  dueDate: null,
  position: n,
  problemId: null,
  attemptCount: 0,
  solvedDate: null,
  state: 'left',
  ...extra,
});
const items: GoalItem[] = [
  item(1, { state: 'solved', solvedDate: '2026-11-20', problemId: 11, attemptCount: 2 }),
  item(2, { state: 'late', dueDate: '2026-11-20' }),
  item(3),
  item(4, { state: 'solved', solvedDate: '2026-09-01', problemId: 14, attemptCount: 1 }),
];
const progress = { total: 4, solved: 2, late: 1, weekPlanned: 1, weekSolved: 0 };

const row = (extra: Partial<GoalListRow> = {}): GoalListRow => ({
  id: 1,
  name: 'Baekjoon 500',
  targetDate: null,
  ...progress,
  alreadyLogged: 2,
  next: [items[1]!, items[2]!],
  ...extra,
});

describe('goal list progress', () => {
  test('the lists on the Coding screen show progress and the next problems', async () => {
    fakeApi({ '/api/coding/goals': { body: { lists: [row()] } } });
    render(<CodingGoals notify={() => undefined} />);
    const lists = await screen.findByLabelText('Your goal lists');
    const bar = within(lists).getByRole('progressbar', { name: 'Baekjoon 500 progress' });
    expect(bar.getAttribute('aria-valuenow')).toBe('2');
    expect(bar.getAttribute('aria-valuemax')).toBe('4');
    expect(lists.textContent).toContain('2 of 4 solved (50%), 1 late, this week 0 of 1 due');
    expect(lists.textContent).toContain('Next: Problem 2 (1002), Problem 3 (1003)');
    // The problems of a list are in the tables of the Problems card, not under the list.
    expect(within(lists).queryByRole('button', { name: 'Baekjoon 500 problems' })).toBeNull();
  });
});

describe('algorithm goals on the Algorithms page', () => {
  const day = (lists: unknown[]) => ({
    '/api/coding/goals/today': { body: { date: '2026-11-26', lists } },
  });

  test('shows what is due, what was solved today and the next problems per list', async () => {
    fakeApi(
      day([
        {
          id: 1,
          name: 'Baekjoon 500',
          planned: [items[0], items[1]],
          solved: [items[0]],
          next: [items[2]],
        },
      ]),
    );
    render(<CodingGoalDay date="2026-11-26" />);
    const card = await screen.findByLabelText('Algorithm goals today');
    expect(card.textContent).toContain('Due today: 1 of 2 solved');
    expect(card.textContent).toContain('Solved today: Problem 1');
    expect(card.textContent).toContain('Next: Problem 3 (1003)');
    expect(card.textContent).toContain('Still to do today: Problem 2');
  });

  test('the Algorithms page shows the goal block above the problem tables (#477)', async () => {
    fakeApi(({ path }: Sent): Answer | undefined => {
      if (path.startsWith('/api/coding/goals/today'))
        return {
          body: {
            date: '2026-11-26',
            lists: [
              { id: 1, name: 'Baekjoon 500', planned: [items[0]], solved: [], next: [items[2]] },
            ],
          },
        };
      if (path === '/api/coding/goals') return { body: { lists: [] } };
      if (path === '/api/coding/table') return { body: { problems: [] } };
      return undefined;
    });
    render(<CodingProblems today="2026-11-26" />);
    const card = await screen.findByLabelText('Algorithm goals today');
    const problems = await screen.findByRole('region', { name: 'Problems' });
    expect(card.compareDocumentPosition(problems) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Log a solve' })).toBeNull();
  });

  test('shows nothing without a goal list', async () => {
    const api = fakeApi(day([]));
    const { container } = render(<CodingGoalDay date="2026-11-26" />);
    await waitFor(() => expect(api.requests.length).toBeGreaterThan(0));
    expect(container.textContent).toBe('');
  });
});
