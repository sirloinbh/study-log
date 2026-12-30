import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { expect, test } from 'vitest';

import { finishedPath } from './finished-stats';
import { apiKey, createQueryClient, useApiQuery } from './lib/query';
import { useRefreshStudyLogs } from './study-log-keys';
import { StudyLogs } from './study-logs';
import { fakeApi } from './test/fake-api';
import { TextbookContents } from './textbook-contents';

// #785, with the app's own query client: its answers stay fresh for 30 seconds, so a screen opened again within that time
// asks the server only for what was invalidated.

const paths = [
  finishedPath('week'),
  '/api/stats/textbooks',
  '/api/stats/finished-days',
  '/api/retrospectives/period?kind=weekly&date=2026-10-26',
];
function Figures() {
  useApiQuery(apiKey(paths[0]!), paths[0]!);
  useApiQuery(apiKey(paths[1]!), paths[1]!);
  useApiQuery(apiKey(paths[2]!), paths[2]!);
  useApiQuery(apiKey('/api/retrospectives/period', 'weekly', '2026-10-26'), paths[3]!);
  // Not made from study logs, so it stays as it is.
  useApiQuery(apiKey('/api/textbooks'), '/api/textbooks');
  return null;
}

function Switch({ first, second }: { first: React.ReactNode; second: React.ReactNode }) {
  const [shown, setShown] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setShown((now) => !now)}>
        Other screen
      </button>
      {shown ? first : second}
    </>
  );
}
const show = (first: React.ReactNode, second: React.ReactNode) =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <Switch first={first} second={second} />
    </QueryClientProvider>,
  );
const other = () => fireEvent.click(screen.getByRole('button', { name: 'Other screen' }));

function Changed() {
  const refresh = useRefreshStudyLogs();
  return (
    <button type="button" onClick={refresh}>
      Log saved or deleted
    </button>
  );
}

test('after a study log changes, the dashboard and the retrospective ask for their figures again', async () => {
  const api = fakeApi(() => ({ body: {} }));
  const asked = (path: string) => api.requests.filter((request) => request.path === path).length;
  show(<Figures />, <Changed />);
  await waitFor(() => paths.forEach((path) => expect(asked(path), path).toBe(1)));
  // Without a change the answers are still fresh.
  other();
  other();
  await new Promise((resolve) => setTimeout(resolve, 20));
  paths.forEach((path) => expect(asked(path), path).toBe(1));

  other();
  fireEvent.click(screen.getByRole('button', { name: 'Log saved or deleted' }));
  other();
  await waitFor(() => paths.forEach((path) => expect(asked(path), path).toBe(2)));
  expect(asked('/api/textbooks')).toBe(1);
});

test('a chapter added on the Textbooks page is in the study log form at once', async () => {
  const chapter = (id: number, title: string) => ({ id, number: '', title, children: [] });
  const contents = [chapter(1, 'Vectors')];
  fakeApi({
    'GET /api/textbooks': {
      body: { textbooks: [{ id: 7, title: 'Linear Algebra', author: '', edition: '' }] },
    },
    'GET /api/textbooks/7/contents': () => ({ body: { contents: [...contents] } }),
    'POST /api/textbooks/7/contents': () => {
      contents.push(chapter(2, 'Matrices'));
      return { status: 201, body: { content: contents[1] } };
    },
    'GET /api/textbooks/7/contents/1/key-sentences': { body: { sentences: [] } },
  });
  show(<StudyLogs today="2026-10-26" />, <TextbookContents textbookId={7} />);
  const pickBook = async () => {
    await screen.findByRole('option', { name: 'Linear Algebra' });
    fireEvent.change(screen.getByLabelText('Textbook'), { target: { value: '7' } });
  };
  await pickBook();
  expect(await screen.findAllByText('Vectors')).not.toHaveLength(0);
  expect(screen.queryByText('Matrices')).toBeNull();

  other();
  fireEvent.click(await screen.findByRole('button', { name: 'Add chapter' }));
  fireEvent.change(screen.getByLabelText('Contents title'), { target: { value: 'Matrices' } });
  fireEvent.submit(screen.getByLabelText('Contents title').closest('form')!);
  expect(await screen.findByText('Matrices')).toBeTruthy();

  other();
  await pickBook();
  expect(await screen.findAllByText('Matrices')).not.toHaveLength(0);
});
