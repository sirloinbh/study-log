import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, test } from 'vitest';

import { bodyOf, emptyGlossaryForm, type GlossaryEntry, listPath } from './glossary';
import { Glossary } from './glossary-page';
import { type Answer, fakeApi } from './test/fake-api';
import { render } from './test/render';

const entry = (over: Partial<GlossaryEntry> & { id: number; title: string }): GlossaryEntry => ({
  kind: 'term',
  description: '',
  date: '2026-12-01',
  textbookId: null,
  textbookTitle: null,
  location: '',
  related: [],
  createdAt: '2026-12-01 09:00',
  updatedAt: '2026-12-01 09:00',
  ...over,
});

const mutex = entry({
  id: 1,
  title: 'Mutex',
  description: 'Mutual exclusion.\n\n```c\nlock(&m);\n```',
  related: [{ id: 2, kind: 'textbook', title: 'Locks chapter' }],
});
const note = entry({
  id: 2,
  kind: 'textbook',
  title: 'Locks chapter',
  textbookId: 7,
  textbookTitle: 'OS Book',
  location: 'ch. 28',
});

function serve(options: { reject?: Answer } = {}) {
  return fakeApi((request): Answer | undefined => {
    const { method, path } = request;
    if (path.startsWith('/api/textbooks'))
      return { body: { textbooks: [{ id: 7, title: 'OS Book', author: '', edition: '' }] } };
    if (path === '/api/glossary/options')
      return {
        body: {
          options: [
            { id: 1, kind: 'term', title: 'Mutex' },
            { id: 2, kind: 'textbook', title: 'Locks chapter' },
          ],
        },
      };
    if (!path.startsWith('/api/glossary')) return undefined;
    if (method === 'GET') {
      const kind = new URL(path, 'http://x').searchParams.get('kind');
      const entries = [mutex, note].filter((item) => item.kind === kind);
      return { body: { entries, total: entries.length } };
    }
    if (options.reject) return options.reject;
    if (method === 'POST') return { status: 201, body: { entry: note } };
    if (method === 'PUT') return { body: { entry: mutex } };
    return { status: 204 };
  });
}

async function open() {
  render(<Glossary today="2026-12-17" />);
  await screen.findByRole('heading', { name: 'Mutex' });
}

const form = () => document.querySelector('form')!;

test('helpers build the request and the list path', () => {
  const filled = {
    ...emptyGlossaryForm('2026-12-17'),
    title: '  Mutex ',
    textbookId: '7',
    location: 'x',
  };
  expect(bodyOf('term', filled)).toMatchObject({ title: 'Mutex', textbookId: null, location: '' });
  expect(bodyOf('textbook', filled)).toMatchObject({ textbookId: 7, location: 'x' });
  expect(
    listPath({
      kind: 'term',
      q: ' a b ',
      textbookId: '7',
      from: '',
      to: '2026-12-31',
      sort: 'title',
    }),
  ).toBe('/api/glossary?kind=term&sort=title&q=a+b&to=2026-12-31');
});

test('terms list with a code box and related links', async () => {
  serve();
  await open();
  expect(screen.getByText(/lock\(&m\);/)).toBeTruthy();
  expect(screen.getByRole('button', { name: /Locks chapter/ })).toBeTruthy();
});

test('the search and sort go to the server', async () => {
  const api = serve();
  await open();
  fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'lock' } });
  await api.requested((r) => r.path.includes('q=lock'));
  fireEvent.change(screen.getByLabelText('Sort'), { target: { value: 'title' } });
  await api.requested((r) => r.path.includes('sort=title'));
});

test('the Textbook notes tab shows notes and their source', async () => {
  serve();
  await open();
  fireEvent.click(screen.getByRole('radio', { name: 'Textbook notes' }));
  expect(await screen.findByRole('heading', { name: 'Locks chapter' })).toBeTruthy();
  expect(screen.getByText(/OS Book · ch\. 28/)).toBeTruthy();
});

test('adding a term posts it without a textbook', async () => {
  const api = serve();
  await open();
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Semaphore' } });
  fireEvent.submit(form());
  const post = await api.requested((r) => r.method === 'POST');
  expect(post.path).toBe('/api/glossary');
  expect(post.body).toMatchObject({
    kind: 'term',
    title: 'Semaphore',
    textbookId: null,
    location: '',
    relatedIds: [],
    date: '2026-12-17',
  });
  expect(await screen.findByText('Added')).toBeTruthy();
});

test('editing puts the entry in the form and saves with PUT', async () => {
  const api = serve();
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Edit: Mutex' }));
  expect(screen.getByLabelText<HTMLInputElement>('Title').value).toBe('Mutex');
  fireEvent.submit(form());
  const put = await api.requested((r) => r.method === 'PUT');
  expect(put.path).toBe('/api/glossary/1');
  expect((put.body as { relatedIds: number[] }).relatedIds).toEqual([2]);
});

test('deleting asks first, then deletes', async () => {
  const api = serve();
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Delete: Mutex' }));
  const dialog = await screen.findByRole('dialog');
  expect(api.sent.some((r) => r.method === 'DELETE')).toBe(false);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  await api.requested((r) => r.method === 'DELETE' && r.path === '/api/glossary/1');
});

test('a server error is shown and the form keeps its text', async () => {
  serve({ reject: { status: 400, body: { error: 'A term has no textbook' } } });
  await open();
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'X' } });
  fireEvent.submit(form());
  await waitFor(() =>
    expect(screen.getByRole('alert').textContent).toContain('A term has no textbook'),
  );
  expect(screen.getByLabelText<HTMLInputElement>('Title').value).toBe('X');
});

test('the related picker reloads its options after an entry is added', async () => {
  const api = serve();
  await open();
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Semaphore' } });
  fireEvent.submit(form());
  await screen.findByText('Added');
  await waitFor(() =>
    expect(api.requests.filter((r) => r.path === '/api/glossary/options').length).toBe(2),
  );
});
