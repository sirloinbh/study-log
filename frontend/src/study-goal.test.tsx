import { cleanup, screen } from '@testing-library/react';
import { expect, test } from 'vitest';

import { StudyGoal, StudyStreak } from './study-goal';
import { fakeApi } from './test/fake-api';
import { render } from './test/render';

const base = {
  date: '2026-10-20',
  goalMinutes: 120,
  studiedMinutes: 60,
  achievementRate: 50,
  streakDays: 0,
  bestStreakDays: 0,
  studiedToday: false,
};

function server(start: Partial<typeof base> = {}) {
  return fakeApi(({ method, path }) =>
    path === '/api/stats/goal' && method === 'GET' ? { body: { ...base, ...start } } : undefined,
  );
}

test('shows today against the fixed 2-hour goal, with the progress bar and no goal form', async () => {
  const api = server();
  render(<StudyGoal />);
  expect(await screen.findByText('1 h of 2 h today')).toBeInTheDocument();
  expect(document.querySelector('[data-goal-rate]')).toHaveTextContent('50%');
  expect(screen.getByRole('progressbar', { name: 'Daily goal progress' })).toHaveAttribute(
    'aria-valuenow',
    '50',
  );
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByRole('spinbutton')).toBeNull();
  expect(api.sent).toEqual([]);
});

test('beyond the goal the bar stops at 100 and the rate keeps counting', async () => {
  server({ studiedMinutes: 300, achievementRate: 250 });
  render(<StudyGoal />);
  expect(await screen.findByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  expect(document.querySelector('[data-goal-rate]')).toHaveTextContent('250%');
});

test('the streak shows the days and no encouragement while today has no study yet', async () => {
  server({ streakDays: 4, studiedToday: false });
  render(<StudyGoal />);
  expect(await screen.findByText('4 days streak')).toBeInTheDocument();
  expect(screen.queryByText(/study today to keep it/)).toBeNull();
});

test('a failed load is reported', async () => {
  fakeApi(({ path }) =>
    path === '/api/stats/goal' ? { status: 500, body: { error: 'Server error' } } : undefined,
  );
  render(<StudyGoal />);
  expect(await screen.findByText(/Could not load the daily goal: Server error/)).toBeVisible();
});

test('a reached goal shows the stamp and the badge; an open one does not', async () => {
  server({ studiedMinutes: 120, achievementRate: 100, streakDays: 3, bestStreakDays: 8 });
  render(<StudyGoal />);
  // The stamp only repeats the badge, so the text is announced once.
  expect(await screen.findAllByText(/Daily goal reached/)).toHaveLength(1);
  expect(screen.queryByRole('img')).toBeNull();
  expect(document.querySelector('[data-slot="achievement-badge"]')).toHaveTextContent(
    'Daily goal reached',
  );
  expect(screen.getByText('Best 8')).toBeInTheDocument();
  cleanup();
  server({ achievementRate: 99 });
  render(<StudyGoal />);
  await screen.findByRole('progressbar');
  expect(document.querySelector('[data-goal-reached]')).toBeNull();
});

test('the Study log page streak shows the current and best streak, and nothing while it loads or fails', async () => {
  server({ streakDays: 5, bestStreakDays: 9 });
  render(<StudyStreak />);
  expect(await screen.findByText('5 days streak')).toBeInTheDocument();
  expect(screen.getByText('Best 9')).toBeInTheDocument();
  cleanup();
  fakeApi(({ path }) =>
    path === '/api/stats/goal' ? { status: 500, body: { error: 'Server error' } } : undefined,
  );
  const { container } = render(<StudyStreak />);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(container.querySelector('[data-study-streak]')).toBeNull();
});
