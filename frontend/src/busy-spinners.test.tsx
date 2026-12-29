import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, test } from 'vitest';

import { fakeApi } from './test/fake-api';
import { render } from './test/render';
import { StudyLogScreen } from './test/study-log-screen';

const today = '2026-10-31';
const log = {
  id: 1,
  studyDate: today,
  startTime: '09:00',
  endTime: '10:00',
  durationMinutes: 60,
  memo: '',
  status: 'done',
  textbookId: null,
  textbookTitle: null,
  contentId: null,
  contentNumber: null,
  contentTitle: null,
  finishedContentIds: [],
  understanding: null,
  goalAchieved: null,
  studyType: 'new',
};

// The writes answer when told to, so the waiting state can be looked at.
function heldServer(logs: unknown[]) {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  fakeApi({
    'GET /api/textbooks': { body: { textbooks: [] } },
    'GET /api/study-logs': { body: { studyLogs: logs } },
    'GET /api/study-logs/calendar': {
      body: { month: today.slice(0, 7), days: [{ date: today, minutes: 60, logs: 1 }] },
    },
    'POST /api/study-logs': { hold: held, status: 201, body: { studyLog: log } },
    'DELETE /api/study-logs/1': { hold: held, status: 204 },
  });
  return release;
}

const spinners = () => document.querySelectorAll('[data-slot="spinner"]');

test('saving spins on the save button only, and stops when done', async () => {
  const release = heldServer([log]);
  render(<StudyLogScreen today={today} />);
  await screen.findAllByRole('button', { name: /Delete log/ });
  fireEvent.submit(document.querySelector('form')!);
  const save = document.querySelector<HTMLButtonElement>('form button[type="submit"]')!;
  await waitFor(() => expect(save.disabled).toBe(true));
  expect(spinners().length).toBe(1);
  expect(save.contains(spinners()[0]!)).toBe(true);
  release();
  await waitFor(() => expect(spinners().length).toBe(0));
});

test('deleting spins on the confirm button, not on save', async () => {
  const release = heldServer([log]);
  render(<StudyLogScreen today={today} />);
  fireEvent.click((await screen.findAllByRole('button', { name: /Delete log/ }))[0]!);
  const confirm = await screen.findByRole('button', { name: 'Delete' });
  fireEvent.click(confirm);
  await waitFor(() => expect(spinners().length).toBe(1));
  expect(confirm.contains(spinners()[0]!)).toBe(true);
  expect(within(confirm).getByRole('status', { name: 'Working' })).toBeTruthy();
  release();
  await waitFor(() => expect(spinners().length).toBe(0));
});
