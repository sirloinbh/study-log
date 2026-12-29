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

function serve(options: { reject?: Answer; hidden?: { id: number } } = {}) {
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
      const entries = [mutex, note].filter(
        (item) => item.kind === kind && item.id !== options.hidden?.id,
      );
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

// #767: typed text is not replaced without a question, and an entry keeps its kind.
const title = () => screen.getByLabelText<HTMLInputElement>('Title');
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const answer = async (name: string) => {
  const dialog = await screen.findByRole('dialog', { name: 'Discard your changes?' });
  fireEvent.click(within(dialog).getByRole('button', { name }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
};

test('a related link to the other kind asks during an edit, and saving keeps the kind', async () => {
  const api = serve();
  await open();
  press('Edit: Mutex');
  fireEvent.change(title(), { target: { value: 'Mutex lock' } });
  press(/^Locks chapter ?\(textbook note\)$/);
  await answer('Keep editing');
  expect(title()).toHaveValue('Mutex lock');
  expect(title()).toHaveFocus();
  expect(screen.getByRole('radio', { name: 'Terms' })).toBeChecked();
  fireEvent.submit(form());
  const put = await api.requested((r) => r.method === 'PUT');
  expect(put.path).toBe('/api/glossary/1');
  expect(put.body).toMatchObject({ kind: 'term', title: 'Mutex lock' });
});

test('following a related link to the other kind ends the edit and focuses the entry', async () => {
  const api = serve();
  await open();
  press('Edit: Mutex');
  // Nothing was changed, so there is nothing to ask.
  press(/^Locks chapter ?\(textbook note\)$/);
  await waitFor(() => expect(document.activeElement?.id).toBe('glossary-2'));
  expect(title()).toHaveValue('');
  fireEvent.change(title(), { target: { value: 'New note' } });
  fireEvent.submit(form());
  // A new entry, not entry 1 saved as another kind.
  expect(await api.requested((r) => r.method === 'POST')).toMatchObject({
    path: '/api/glossary',
    body: { kind: 'textbook', title: 'New note' },
  });
  expect(api.sent.some((r) => r.method === 'PUT')).toBe(false);
});

test('a related entry the list leaves out does not take focus later', async () => {
  const options: { hidden?: { id: number } } = { hidden: { id: 2 } };
  const api = serve(options);
  await open();
  press(/^Locks chapter ?\(textbook note\)$/);
  expect(await screen.findByText('No textbook notes yet')).toBeInTheDocument();
  delete options.hidden;
  screen.getByLabelText('Search').focus();
  fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'lock' } });
  await api.requested((r) => r.path.includes('q=lock'));
  expect(await screen.findByRole('heading', { name: 'Locks chapter' })).toBeInTheDocument();
  expect(screen.getByLabelText('Search')).toHaveFocus();
});

test('a tab switch asks while the form has unsaved text', async () => {
  serve();
  await open();
  fireEvent.change(title(), { target: { value: 'Semaphore' } });
  fireEvent.click(screen.getByRole('radio', { name: 'Textbook notes' }));
  await answer('Keep editing');
  expect(title()).toHaveValue('Semaphore');
  expect(screen.getByRole('radio', { name: 'Terms' })).toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: 'Textbook notes' }));
  await answer('Discard');
  expect(screen.getByRole('radio', { name: 'Textbook notes' })).toBeChecked();
  expect(title()).toHaveValue('');
});

test('Edit on an entry and Cancel ask while the form has unsaved text', async () => {
  serve();
  await open();
  fireEvent.change(title(), { target: { value: 'Semaphore' } });
  press('Edit: Mutex');
  await answer('Discard');
  expect(title()).toHaveValue('Mutex');
  expect(title()).toHaveFocus();
  fireEvent.change(title(), { target: { value: 'Mutex 2' } });
  press('Cancel');
  await answer('Keep editing');
  expect(title()).toHaveValue('Mutex 2');
  press('Cancel');
  await answer('Discard');
  expect(title()).toHaveValue('');
  // An unchanged edit is cancelled at once.
  press('Edit: Mutex');
  press('Cancel');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(title()).toHaveValue('');
});

test('leaving the page asks only while the form has unsaved text', async () => {
  serve();
  await open();
  const leave = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(leave()).toBe(false);
  fireEvent.change(title(), { target: { value: 'Semaphore' } });
  expect(leave()).toBe(true);
  fireEvent.change(title(), { target: { value: '' } });
  expect(leave()).toBe(false);
});

// #775: 60 terms, 50 to a page; the last one is related to the first.
function servePages(hold?: () => Promise<unknown> | undefined) {
  const terms = Array.from({ length: 60 }, (_, i) =>
    entry({
      id: i + 1,
      title: `Term ${i + 1}`,
      related: i === 0 ? [{ id: 60, kind: 'term', title: 'Term 60' }] : [],
    }),
  );
  return fakeApi(({ path }): Answer | undefined => {
    const url = new URL(path, 'http://x');
    if (url.pathname === '/api/textbooks') return { body: { textbooks: [] } };
    if (url.pathname === '/api/glossary/options') return { body: { options: [] } };
    if (url.pathname !== '/api/glossary') return undefined;
    const q = url.searchParams.get('q') ?? '';
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const found = terms.filter((term) => term.title.includes(q));
    const wait = q ? hold?.() : undefined;
    return {
      body: { entries: found.slice(offset, offset + 50), total: found.length },
      ...(wait && { hold: wait }),
    };
  });
}

test('typing a word sends one search, and the list and its count stay until the answer', async () => {
  let release: (value?: unknown) => void = () => undefined;
  const held = new Promise((resolve) => (release = resolve));
  const api = servePages(() => held);
  render(<Glossary today="2026-12-17" />);
  const count = await screen.findByText('Showing 50 of 60');
  const list = document.querySelector('.glossary-entries');
  for (const value of ['T', 'Te', 'Ter', 'Term', 'Term 6', 'Term 60'])
    fireEvent.change(screen.getByLabelText('Search'), { target: { value } });
  await api.requested((r) => r.path.includes('q='));
  expect(count).toBeInTheDocument();
  expect(document.querySelector('.glossary-entries')).toBe(list);
  expect(screen.getByRole('heading', { name: 'Term 1' })).toBeInTheDocument();
  release();
  await waitFor(() => expect(count).toHaveTextContent('1 entry'));
  expect(document.querySelector('.glossary-entries')).toBe(list);
  expect(api.requests.filter((r) => r.path.includes('q=')).map((r) => r.path)).toEqual([
    '/api/glossary?kind=term&sort=newest&q=Term+60',
  ]);
});

test('Show more adds the next page and focuses its first entry', async () => {
  const api = servePages();
  render(<Glossary today="2026-12-17" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Show more' }));
  expect((await api.requested((r) => r.path.includes('offset='))).path).toContain('offset=50');
  expect(await screen.findByText('60 entries')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  await waitFor(() => expect(document.activeElement?.id).toBe('glossary-51'));
});

test('a related entry past the first page is searched for and focused', async () => {
  servePages();
  render(<Glossary today="2026-12-17" />);
  await screen.findByRole('heading', { name: 'Term 1' });
  press(/^Term 60/);
  await waitFor(() => expect(document.activeElement?.id).toBe('glossary-60'));
  expect(screen.getByLabelText('Search')).toHaveValue('Term 60');
});
