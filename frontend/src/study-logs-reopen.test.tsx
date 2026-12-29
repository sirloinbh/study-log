import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { expect, test } from 'vitest';

import { createQueryClient } from './lib/query';
import { StudyLogPage } from './study-log-pages';
import { type Answer, fakeApi } from './test/fake-api';

// These tests use the app's own query client. The shared test `render` sets gcTime 0, which drops
// the cached log the moment the form closes and so hides what a second edit starts from (#764).
const saved = {
  id: 5,
  studyDate: '2026-10-21',
  startTime: '09:00',
  endTime: '10:30',
  durationMinutes: 90,
  memo: 'first memo',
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
const missing: Answer = { status: 404, body: { error: 'Study log not found' } };

const page = () => (
  <QueryClientProvider client={createQueryClient()}>
    <MemoryRouter initialEntries={['/?edit=5']}>
      <Routes>
        <Route path="/" element={<StudyLogPage today="2026-10-26" />} />
        <Route path="/history" element={<Link to="/?edit=5">Edit again</Link>} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>
);

function openEdit(read: (log: typeof saved, count: number) => Answer) {
  let log = saved;
  let reads = 0;
  const api = fakeApi({
    'GET /api/study-logs/5': () => read(log, ++reads),
    'PUT /api/study-logs/5': ({ body }) => {
      log = { ...log, ...(body as object) };
      return { body: { studyLog: log } };
    },
    'GET /api/textbooks': { body: { textbooks: [] } },
    'GET /api/reviews/today/count': { body: { count: 0 } },
  });
  render(page());
  return api;
}

const memo = () => screen.getByLabelText<HTMLTextAreaElement>('Memo');
const reopen = async () => fireEvent.click(await screen.findByRole('link', { name: 'Edit again' }));

test('reopening a log right after saving it shows the saved values, and saving again keeps them (#764)', async () => {
  // The second read is the refresh right after the save. It is still on its way when the form closes,
  // so leaving the page cancels it, as on a real network.
  const api = openEdit((log, count) => ({
    body: { studyLog: log },
    ...(count === 2 ? { hold: new Promise(() => {}) } : {}),
  }));
  await waitFor(() => expect(memo().value).toBe('first memo'));
  fireEvent.change(memo(), { target: { value: 'second memo' } });
  fireEvent.submit(memo().closest('form')!);
  await reopen();
  await screen.findByRole('heading', { name: 'Edit the study log' });
  expect(memo().value).toBe('second memo');
  fireEvent.submit(memo().closest('form')!);
  await screen.findByRole('link', { name: 'Edit again' });
  expect(api.sent.map((r) => (r.body as { memo: string }).memo)).toEqual([
    'second memo',
    'second memo',
  ]);
});

test('a reopened log waits for the server, so a change made elsewhere is in the form (#764)', async () => {
  let changedElsewhere = false;
  openEdit((log) => ({
    body: { studyLog: changedElsewhere ? { ...log, memo: 'from the phone' } : log },
  }));
  await waitFor(() => expect(memo().value).toBe('first memo'));
  changedElsewhere = true;
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await reopen();
  await screen.findByRole('heading', { name: 'Edit the study log' });
  expect(memo().value).toBe('from the phone');
});

test('a reopened log that can no longer be read shows the error, not the cached copy (#764)', async () => {
  openEdit((log, count) => (count === 1 ? { body: { studyLog: log } } : missing));
  await waitFor(() => expect(memo().value).toBe('first memo'));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await reopen();
  expect(await screen.findByText(/Study log not found/)).toHaveAttribute('role', 'alert');
  expect(screen.queryByLabelText('Memo')).toBeNull();
});

test('a refresh that fails during an edit keeps the form and what was typed (#764)', async () => {
  const api = openEdit((log, count) => (count === 1 ? { body: { studyLog: log } } : missing));
  await waitFor(() => expect(memo().value).toBe('first memo'));
  fireEvent.change(memo(), { target: { value: 'typed' } });
  // React Query reads stale data again when the window becomes visible.
  window.dispatchEvent(new Event('visibilitychange'));
  await waitFor(() =>
    expect(api.requests.filter((r) => r.path === '/api/study-logs/5')).toHaveLength(2),
  );
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(memo().value).toBe('typed');
});

test('a save over a newer change is refused, keeps what was typed and offers the saved log (#768)', async () => {
  let current = { ...saved, version: '1' };
  const api = fakeApi({
    'GET /api/study-logs/5': () => ({ body: { studyLog: current } }),
    'PUT /api/study-logs/5': ({ body }) => {
      const { version, ...log } = body as typeof current;
      if (version !== current.version)
        return { status: 409, body: { error: 'This study log was changed elsewhere' } };
      current = { ...current, ...log, version: '3' };
      return { body: { studyLog: current } };
    },
    'GET /api/textbooks': { body: { textbooks: [] } },
    'GET /api/reviews/today/count': { body: { count: 0 } },
  });
  render(page());
  await waitFor(() => expect(memo().value).toBe('first memo'));
  // The assistant appends to the memo while the form is open.
  current = { ...current, memo: 'first memo\n\nfrom the assistant', version: '2' };
  fireEvent.change(memo(), { target: { value: 'typed' } });
  fireEvent.submit(memo().closest('form')!);
  expect(await screen.findByText('This study log was changed elsewhere')).toHaveAttribute(
    'role',
    'alert',
  );
  // The refresh after the refused save does not change what the form is based on.
  await waitFor(() =>
    expect(api.requests.filter((r) => r.method === 'GET' && r.path.endsWith('/5'))).toHaveLength(2),
  );
  expect(memo().value).toBe('typed');
  fireEvent.submit(memo().closest('form')!);
  await waitFor(() => expect(api.sent).toHaveLength(2));
  expect((api.sent[1]!.body as { version: string }).version).toBe('1');

  const reload = await screen.findByRole('button', { name: 'Load the saved study log' });
  await waitFor(() => expect(reload).toBeEnabled());
  fireEvent.click(reload);
  fireEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
  expect(memo().value).toBe('typed');
  fireEvent.click(reload);
  fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
  await waitFor(() => expect(memo().value).toBe('first memo\n\nfrom the assistant'));
  expect(screen.queryByRole('button', { name: 'Load the saved study log' })).toBeNull();
  await waitFor(() => expect(memo()).toBeEnabled());
  fireEvent.change(memo(), { target: { value: 'both' } });
  fireEvent.submit(memo().closest('form')!);
  await screen.findByRole('link', { name: 'Edit again' });
  expect(current.memo).toBe('both');
});
