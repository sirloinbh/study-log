import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, test } from 'vitest';

import { StudyHistory } from './study-history';
import { studyLogSearchPath } from './study-logs-data';
import { type Api, fakeApi } from './test/fake-api';
import { render } from './test/render';
import { StudyLogScreen } from './test/study-log-screen';

type Log = {
  id: number;
  studyDate: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  memo: string;
  status: string;
  textbookId: number | null;
  textbookTitle: string | null;
  contentId: null;
  contentNumber: null;
  contentTitle: null;
  finishedContentIds: number[];
  understanding: null;
  goalAchieved: null;
};

const log = (id: number, studyDate: string, memo: string, book?: number): Log => ({
  id,
  studyDate,
  startTime: '09:00',
  endTime: '10:00',
  durationMinutes: 60,
  memo,
  status: 'done',
  textbookId: book ?? null,
  textbookTitle: book ? '선형대수' : null,
  contentId: null,
  contentNumber: null,
  contentTitle: null,
  finishedContentIds: [],
  understanding: null,
  goalAchieved: null,
});

const stored = [
  log(1, '2026-10-20', '고유값 정리', 1),
  log(2, '2026-10-12', '고유벡터가 어려움'),
  log(3, '2026-09-01', '행렬'),
];

// The study log API filtering like the server.
function server(initial: Log[], options: { failSearch?: boolean } = {}) {
  const logs = [...initial];
  return fakeApi(({ method, path }) => {
    if (path === '/api/textbooks')
      return { body: { textbooks: [{ id: 1, title: '선형대수', author: '', edition: '' }] } };
    if (path.startsWith('/api/study-logs/calendar'))
      return { body: { month: '2026-10', days: [] } };
    const removed = path.match(/^\/api\/study-logs\/(\d+)$/);
    if (removed && method === 'DELETE') {
      logs.splice(
        logs.findIndex((l) => l.id === Number(removed[1])),
        1,
      );
      return { status: 204 };
    }
    const [base, query = ''] = path.split('?');
    if (base !== '/api/study-logs') return undefined;
    const params = Object.fromEntries(
      query
        .split('&')
        .filter(Boolean)
        .map((pair) => pair.split('=').map(decodeURIComponent)),
    );
    if (params.limit === '100' && options.failSearch)
      return { status: 500, body: { error: 'Server error' } };
    const words = (params.q ?? '').toLowerCase();
    const found = logs.filter(
      (l) =>
        (!params.date || l.studyDate === params.date) &&
        (!words || l.memo.toLowerCase().includes(words)) &&
        (!params.from || l.studyDate >= params.from) &&
        (!params.to || l.studyDate <= params.to) &&
        (!params.textbookId || l.textbookId === Number(params.textbookId)),
    );
    return { body: { studyLogs: found } };
  });
}

// The search requests: those with a limit of 100, which only the search card asks for.
const searchesOf = (api: Api) =>
  api.requests.filter((r) => r.path.includes('limit=100')).map((r) => r.path);

const card = () => screen.getByRole('region', { name: 'Study log search' });
const results = () =>
  Array.from(card().querySelectorAll('.search-results > li')).map((li) => li.textContent ?? '');
const fillIn = (label: string, value: string) =>
  fireEvent.change(within(card()).getByLabelText(label), { target: { value } });
const search = () => fireEvent.submit(card().querySelector('form')!);

async function open(...args: Parameters<typeof server>) {
  const api = server(...args);
  render(<StudyLogScreen today="2026-10-22" />);
  await within(card()).findByRole('option', { name: '선형대수' });
  return api;
}

test('a search asks with every filled condition and lists the matches', async () => {
  const api = await open(stored);
  fillIn('Search term', ' 고유 ');
  fillIn('Start date', '2026-10-01');
  search();
  expect(await within(card()).findByText('Found 2')).toBeInTheDocument();
  expect(searchesOf(api)).toEqual([
    '/api/study-logs?q=%EA%B3%A0%EC%9C%A0&from=2026-10-01&limit=100',
  ]);
  const found = results();
  expect(found).toHaveLength(2);
  expect(found[0]).toMatch(/2026-10-20.*1 h.*Done.*선형대수.*고유값 정리/s);
  expect(found[1]).toMatch(/고유벡터가 어려움/);
});

test('the textbook condition narrows the search', async () => {
  const api = await open(stored);
  const select = within(card()).getByLabelText('Textbook');
  expect(
    within(select)
      .getAllByRole('option')
      .map((n) => n.textContent),
  ).toEqual(['All', '선형대수']);
  fillIn('Textbook', '1');
  search();
  await waitFor(() => expect(results()).toHaveLength(1));
  expect(searchesOf(api).at(-1)).toBe('/api/study-logs?textbookId=1&limit=100');
});

test('no match says so and a failed search is reported without old results', async () => {
  await open(stored);
  fillIn('Search term', '없는말');
  search();
  expect(await within(card()).findByText('No results')).toBeInTheDocument();

  cleanup();
  await open(stored, { failSearch: true });
  search();
  expect(await within(card()).findByText(/Could not search: Server error/)).toBeInTheDocument();
  expect(results()).toHaveLength(0);
});

test('deleting a log on the History page searches the shown results again', async () => {
  const api = await open(stored);
  fillIn('Search term', '고유');
  search();
  await waitFor(() => expect(results()).toHaveLength(2));
  const recent = within(document.getElementById('study-log-list')!.closest('section')!);
  fireEvent.click(recent.getByRole('button', { name: /Delete log: 2026-10-20/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(results()).toHaveLength(1));
  expect(searchesOf(api)).toHaveLength(2);
});

test('the search request leaves out blank conditions', () => {
  expect(studyLogSearchPath({ q: '  ', from: '', to: '', textbookId: '' })).toBe(
    '/api/study-logs?limit=100',
  );
  expect(studyLogSearchPath({ q: '50%', from: '', to: '2026-10-31', textbookId: '3' })).toBe(
    '/api/study-logs?q=50%25&to=2026-10-31&textbookId=3&limit=100',
  );
});

// #593: marked matches, recent searches, the empty state and the address.
const reset = () => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
};

test('matching words are wrapped in <mark> in the memo and the textbook, and the count is announced (#593)', async () => {
  reset();
  await open(stored);
  fillIn('Search term', '고유');
  search();
  expect(await within(card()).findByText('Found 2')).toHaveAttribute('role', 'status');
  const marks = Array.from(card().querySelectorAll('.search-results mark')).map(
    (m) => m.textContent,
  );
  expect(marks).toEqual(['고유', '고유']);
  expect(card().querySelector('.search-results mark')?.closest('p')).toHaveTextContent(
    '고유값 정리',
  );
});

test('the recent terms are remembered, newest first, and offered while the box is empty (#593)', async () => {
  reset();
  await open(stored);
  for (const term of ['a1', 'a2', 'a3', 'a4', 'A3']) {
    fillIn('Search term', term);
    search();
    await within(card()).findByText(/No results for/);
  }
  fillIn('Search term', '');
  const recent = within(card()).getByRole('region', { name: 'Recent searches' });
  expect(
    within(recent)
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label') ?? b.textContent),
  ).toEqual([
    'Clear all',
    'A3',
    'Remove A3',
    'a4',
    'Remove a4',
    'a2',
    'Remove a2',
    'a1',
    'Remove a1',
  ]);
  // One term can be taken off the list.
  fireEvent.click(within(recent).getByRole('button', { name: 'Remove a1' }));
  expect(within(recent).queryByRole('button', { name: 'a1' })).toBeNull();
  // They are shown only while the box is empty.
  fillIn('Search term', 'x');
  expect(within(card()).queryByRole('region', { name: 'Recent searches' })).toBeNull();

  fillIn('Search term', '');
  fireEvent.click(
    within(within(card()).getByRole('region', { name: 'Recent searches' })).getByRole('button', {
      name: 'a4',
    }),
  );
  await waitFor(() => expect(within(card()).getByLabelText('Search term')).toHaveValue('a4'));
  fillIn('Search term', '');
  fireEvent.click(within(card()).getByRole('button', { name: 'Clear all' }));
  expect(within(card()).queryByRole('region', { name: 'Recent searches' })).toBeNull();
  expect(window.localStorage.getItem('study-log:recent-searches')).toBe('[]');
});

test('an empty result suggests widening the date range or clearing the filters (#593)', async () => {
  reset();
  const api = await open(stored);
  fillIn('Search term', '행렬');
  fillIn('Start date', '2026-10-01');
  search();
  expect(await within(card()).findByText('No results for “행렬”')).toBeInTheDocument();

  fireEvent.click(within(card()).getByRole('button', { name: 'Widen the date range' }));
  expect(await within(card()).findByText('Found 1')).toBeInTheDocument();
  expect(within(card()).getByLabelText('Start date')).toHaveValue('');
  expect(searchesOf(api).at(-1)).toBe('/api/study-logs?q=%ED%96%89%EB%A0%AC&limit=100');

  fillIn('Search term', '없는말');
  fillIn('Textbook', '1');
  search();
  await within(card()).findByText('No results for “없는말”');
  expect(within(card()).queryByRole('button', { name: 'Widen the date range' })).toBeNull();
  fireEvent.click(within(card()).getByRole('button', { name: 'Clear filters' }));
  expect(within(card()).getByLabelText('Search term')).toHaveValue('');
  expect(within(card()).getByLabelText('Textbook')).toHaveValue('');
  expect(within(card()).queryByText(/No results/)).toBeNull();
});

test('the conditions are kept in the address and searched again when it is opened (#593)', async () => {
  reset();
  await open(stored);
  fillIn('Search term', '고유');
  fillIn('Textbook', '1');
  search();
  await within(card()).findByText('Found 1');
  expect(new URLSearchParams(window.location.search).toString()).toBe(
    'q=%EA%B3%A0%EC%9C%A0&book=1',
  );

  cleanup();
  const api = await open(stored);
  await within(card()).findByText('Found 1');
  expect(within(card()).getByLabelText('Search term')).toHaveValue('고유');
  expect(searchesOf(api)).toEqual(['/api/study-logs?q=%EA%B3%A0%EC%9C%A0&textbookId=1&limit=100']);
  reset();
});

test('a found log can be edited and deleted from the results (#774)', async () => {
  const api = server(stored);
  const edited: number[] = [];
  render(<StudyHistory today="2026-10-22" onEdit={(id) => edited.push(id)} />);
  fillIn('Search term', '행렬');
  search();
  await waitFor(() => expect(results()).toHaveLength(1));
  fireEvent.click(within(card()).getByRole('button', { name: /Edit log: 2026-09-01/ }));
  expect(edited).toEqual([3]);

  // Cancel goes back to the button of this list, although the log is in the recent list too.
  const remove = within(card()).getByRole('button', { name: /Delete log: 2026-09-01/ });
  fireEvent.click(remove);
  const dialogs = await screen.findAllByRole('dialog');
  expect(dialogs).toHaveLength(1);
  fireEvent.click(within(dialogs[0]!).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(remove).toHaveFocus());

  fireEvent.click(remove);
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(results()).toHaveLength(0));
  expect(api.sent.map((r) => `${r.method} ${r.path}`)).toEqual(['DELETE /api/study-logs/3']);
  expect(within(card()).getByText('Deleted')).toHaveAttribute('role', 'status');
  await waitFor(() =>
    expect(within(card()).getByRole('heading', { name: 'Study log search' })).toHaveFocus(),
  );
});

test('Load more adds to the recent logs and stops at the end of them (#774)', async () => {
  const all = Array.from({ length: 35 }, (_, i) => log(i + 1, '2026-10-20', `Memo ${i + 1}`));
  const api = fakeApi(({ path }) => {
    if (path === '/api/textbooks') return { body: { textbooks: [] } };
    if (path.startsWith('/api/study-logs/calendar'))
      return { body: { month: '2026-10', days: [] } };
    const limit = path.match(/limit=(\d+)/);
    return { body: { studyLogs: limit ? all.slice(0, Number(limit[1])) : [] } };
  });
  render(<StudyHistory today="2026-10-22" onEdit={() => {}} />);
  const rows = () => document.querySelectorAll('.log-list > li').length;
  await waitFor(() => expect(rows()).toBe(20));
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  expect(rows()).toBe(20);
  await waitFor(() => expect(rows()).toBe(35));
  expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  expect(api.requests.some((r) => r.path === '/api/study-logs?limit=40')).toBe(true);
});
