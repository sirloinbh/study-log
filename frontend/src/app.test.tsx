import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';

import { App } from './app';
import { fakeApi } from './test/fake-api';
import { render } from './test/render';

// jsdom has no ResizeObserver; the Radix checkbox on the Algorithms page measures itself with one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const failing = { status: 500, body: { error: 'Test server' } };

// /api/health answers with the server date; the pages' own endpoints fail, so pages show their
// own errors.
function server(health: { body: object; status?: number }) {
  return fakeApi({
    'GET /api/health': {
      body: health.body,
      ...(health.status === undefined ? {} : { status: health.status }),
    },
    ...Object.fromEntries(
      [
        '/api/calendar-sync/status',
        '/api/coding/goals',
        '/api/level',
        '/api/coding/problems',
        '/api/coding/problems?limit=6',
        '/api/coding/summary',
        '/api/coding/table',
        '/api/retrospectives/period',
        '/api/retrospectives',
        '/api/reviews/today',
        '/api/reviews/today/count',
        '/api/schedules',
        '/api/stats/finished-days',
        '/api/stats/reviews',
        '/api/stats/finished-contents',
        '/api/stats/textbooks',
        '/api/study-logs/calendar',
        '/api/study-logs',
        '/api/textbooks',
      ].map((path) => [`GET ${path}`, failing]),
    ),
  });
}

test('the study log is the first page and shows the server date', async () => {
  server({ body: { today: '2026-10-26' } });
  render(<App />);
  expect(screen.getByRole('heading', { level: 1, name: 'Study log' })).toBeInTheDocument();
  expect(await screen.findByText('Server connected · 2026-10-26')).toBeInTheDocument();
});

test('reports a server error as an alert and still opens the page body', async () => {
  server({ body: { error: 'Cannot connect to the database' }, status: 503 });
  render(<App />);
  expect(await screen.findByText('Cannot connect to the database')).toHaveAttribute(
    'role',
    'alert',
  );
  // The pages use the client's own date, so they do not wait for the health check.
  expect(document.querySelector('.legacy')).not.toBeNull();
});

test('each page has its own address and is marked in the main menu', async () => {
  server({ body: { today: '2026-10-26' } });
  render(<App />);
  const menu = screen.getByRole('navigation', { name: 'Main menu' });
  for (const [label, path] of [
    ['Schedules', '/schedules'],
    ['Reviews', '/reviews'],
    ['Textbooks', '/textbooks'],
    ['Retrospectives', '/retrospectives'],
    ['Dashboard', '/dashboard'],
    ['Settings', '/settings'],
  ]) {
    fireEvent.click(within(menu).getByRole('link', { name: label! }));
    expect(window.location.pathname).toBe(path);
    expect(await screen.findByRole('heading', { level: 1, name: label! })).toBeInTheDocument();
    expect(within(menu).getByRole('link', { name: label! })).toHaveAttribute(
      'aria-current',
      'page',
    );
  }
});

test('each page sets its own document title (#777)', async () => {
  server({ body: { today: '2026-10-26' } });
  render(<App />);
  await waitFor(() => expect(document.title).toBe('Study log · Study Log'));
  const menu = screen.getByRole('navigation', { name: 'Main menu' });
  // Level draws its own header.
  for (const label of ['History', 'Glossary', 'Level', 'Settings']) {
    fireEvent.click(within(menu).getByRole('link', { name: label }));
    await waitFor(() => expect(document.title).toBe(`${label} · Study Log`));
  }
});

// #535: the page container rule in style.css gives cards a 960px width, a 20px gap and 16px headings.
// Algorithms, Settings and the Week and 12 weeks views were outside it, so their cards touched.
const pageContainer =
  '.study-logs, .textbooks, .stats, .retrospectives, .schedules, .reviews, .coding, .settings, .dashboard-view';

test('every page puts its cards inside a page container (#535)', async () => {
  server({ body: { today: '2026-10-26' } });
  for (const [path, title] of [
    ['/', 'Study log'],
    ['/schedules', 'Schedules'],
    ['/reviews', 'Reviews'],
    ['/textbooks', 'Textbooks'],
    ['/coding', 'Algorithms'],
    ['/retrospectives', 'Retrospectives'],
    ['/dashboard', 'Dashboard'],
    ['/dashboard?view=week', 'Dashboard'],
    ['/dashboard?view=twelve-weeks', 'Dashboard'],
    ['/settings', 'Settings'],
  ]) {
    window.history.replaceState(null, '', path);
    const { unmount } = render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: title! })).toBeInTheDocument();
    await waitFor(() => expect(document.querySelectorAll('main .card').length).toBeGreaterThan(0));
    const outside = [...document.querySelectorAll('main .card')].filter(
      (card) => !card.closest(pageContainer),
    );
    expect(outside, path).toEqual([]);
    unmount();
  }
});

test('saving a log and completing a review update the badge, and the pages stay mounted', async () => {
  let due = 1;
  fakeApi({
    'GET /api/health': { body: { today: '2026-10-26' } },
    'GET /api/reviews/today/count': () => ({ body: { count: due } }),
    'GET /api/reviews/today': () => ({
      body: {
        today: '2026-10-26',
        reviews: Array.from({ length: due }, (_, index) => ({
          id: index + 1,
          round: 1,
          dueDate: '2026-10-26',
          studyDate: '2026-10-25',
          memo: '',
          textbookTitle: null,
          contentNumber: null,
          contentTitle: null,
          finishedContentIds: [],
        })),
      },
    }),
    'POST /api/study-logs': () => {
      due = 2;
      return { body: { studyLog: {} } };
    },
    'POST /api/reviews/1/complete': () => {
      due -= 1;
      return { body: { next: { round: 2, dueDate: '2026-10-28' } } };
    },
    'POST /api/reviews/2/complete': () => {
      due -= 1;
      return { body: { next: { round: 2, dueDate: '2026-10-28' } } };
    },
    'GET /api/study-logs': { body: { studyLogs: [] } },
    'GET /api/study-logs/calendar': failing,
    'GET /api/textbooks': { body: { textbooks: [] } },
  });
  window.history.replaceState(null, '', '/');
  render(<App />);
  await screen.findByRole('link', { name: '1 review today' });

  const form = document.querySelector('.study-logs form')!;
  fireEvent.submit(form);
  await screen.findByRole('link', { name: '2 reviews today' });
  // Counting again re-renders the app; a remounted page would lose what is being typed.
  expect(document.querySelector('.study-logs form')).toBe(form);

  const menu = screen.getByRole('navigation', { name: 'Main menu' });
  fireEvent.click(within(menu).getByRole('link', { name: 'Reviews' }));
  const heading = await screen.findByRole('heading', { name: 'Reviews for today (2)' });
  const card = heading.closest('section');
  fireEvent.click(screen.getAllByRole('button', { name: /Complete review/ })[0]!);
  await screen.findByRole('link', { name: '1 review today' });
  expect(heading.closest('section')).toBe(card);
  expect(heading.isConnected).toBe(true);
}, 40_000); // the review Undo hold (#589) takes about 6 s

test('an unknown address falls back to the study log', async () => {
  server({ body: { today: '2026-10-26' } });
  window.history.replaceState(null, '', '/no-such-page');
  render(<App />);
  expect(await screen.findByRole('heading', { level: 1, name: 'Study log' })).toBeInTheDocument();
  expect(window.location.pathname).toBe('/');
});

test('the menu lists the day log, History, the other pages, Dashboard, Level, and Settings last, with no Week or 12 weeks item', () => {
  server({ body: { today: '2026-10-26' } });
  render(<App />);
  const menu = screen.getByRole('navigation', { name: 'Main menu' });
  const labels = within(menu)
    .getAllByRole('link')
    .map((link) => link.textContent?.trim());
  expect(labels.slice(0, 3)).toEqual(['Study log', 'History', 'Schedules']);
  expect(labels).not.toContain('Week');
  expect(labels).not.toContain('12 weeks');
  expect(labels).toContain('Algorithms');
  expect(labels.slice(-3)).toEqual(['Dashboard', 'Level', 'Settings']);
});

test('Edit on the History page opens the Study log form with that log, and saving goes back', async () => {
  const log = {
    id: 7,
    studyDate: '2026-10-21',
    startTime: '09:00',
    endTime: '10:30',
    durationMinutes: 90,
    memo: 'matrix',
    status: 'done',
    textbookId: null,
    textbookTitle: null,
    contentId: null,
    contentNumber: null,
    contentTitle: null,
    understanding: null,
    difficulties: '',
    goalAchieved: null,
    studyType: 'new',
  };
  fakeApi({
    'GET /api/health': { body: { today: '2026-10-26' } },
    'GET /api/study-logs': { body: { studyLogs: [log] } },
    'GET /api/reviews/today/count': { body: { count: 0 } },
    'GET /api/study-logs/7': { body: { studyLog: log } },
    'PUT /api/study-logs/7': { body: { studyLog: log } },
    'GET /api/study-logs/calendar': { body: { month: '2026-10', days: [] } },
    'GET /api/textbooks': { body: { textbooks: [] } },
  });
  window.history.replaceState(null, '', '/history');
  render(<App />);
  expect(await screen.findByRole('heading', { level: 1, name: 'History' })).toBeInTheDocument();
  // The Study log page has no recent list: the form is not on this page.
  expect(screen.queryByLabelText('Memo')).toBeNull();
  fireEvent.click((await screen.findAllByRole('button', { name: /Edit log/ }))[0]!);
  expect(await screen.findByRole('heading', { level: 1, name: 'Study log' })).toBeInTheDocument();
  expect(window.location.search).toBe('?edit=7');
  await waitFor(() =>
    expect(screen.getByLabelText<HTMLTextAreaElement>('Memo').value).toBe('matrix'),
  );
  expect(screen.queryByRole('heading', { name: 'Recent logs' })).toBeNull();
  fireEvent.submit(screen.getByLabelText('Memo').closest('form')!);
  expect(await screen.findByRole('heading', { level: 1, name: 'History' })).toBeInTheDocument();
  expect(window.location.pathname).toBe('/history');
  // The saved edit is confirmed on the page the user lands on, once (#497).
  expect(await screen.findByText('Updated')).toHaveAttribute('role', 'status');
  await waitFor(() => expect(window.history.state?.usr ?? null).toBeNull());
});

// #763: a changed edit has the unsaved-changes guard's extra history entry on top. Opens the edit from
// History, as a user does, and changes the memo.
async function changeAnEdit() {
  const log = {
    id: 7,
    studyDate: '2026-10-21',
    startTime: '09:00',
    endTime: '10:30',
    durationMinutes: 90,
    memo: 'matrix',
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
  const api = fakeApi({
    'GET /api/health': { body: { today: '2026-10-26' } },
    'GET /api/study-logs': { body: { studyLogs: [log] } },
    'GET /api/reviews/today/count': { body: { count: 0 } },
    'GET /api/reviews/today': { body: { today: '2026-10-26', reviews: [] } },
    'GET /api/study-logs/7': { body: { studyLog: log } },
    'PUT /api/study-logs/7': { body: { studyLog: log } },
    'GET /api/study-logs/calendar': { body: { month: '2026-10', days: [] } },
    'GET /api/textbooks': { body: { textbooks: [] } },
  });
  window.history.replaceState(null, '', '/history');
  render(<App />);
  fireEvent.click((await screen.findAllByRole('button', { name: /Edit log/ }))[0]!);
  const memo = await screen.findByLabelText<HTMLTextAreaElement>('Memo');
  await waitFor(() => expect(memo.value).toBe('matrix'));
  fireEvent.change(memo, { target: { value: 'matrix and vectors' } });
  await waitFor(() => expect(window.history.state).toMatchObject({ unsavedGuard: true }));
  return api;
}

// `history.back()` takes effect a moment later, so an undone navigation shows only after a wait.
const settled = () => new Promise((resolve) => setTimeout(resolve, 200));

test('saving a changed edit ends on History and stays there (#763)', async () => {
  const api = await changeAnEdit();
  // jsdom drops a pending `back()` when the page replaces its entry (the notice does), a browser may
  // not, so the call itself is checked too.
  const back = vi.spyOn(window.history, 'back');
  fireEvent.submit(screen.getByLabelText('Memo').closest('form')!);
  expect(await screen.findByText('Updated')).toHaveAttribute('role', 'status');
  await settled();
  expect(window.location.pathname + window.location.search).toBe('/history');
  expect(screen.getByRole('heading', { level: 1, name: 'History' })).toBeInTheDocument();
  expect(api.sent).toHaveLength(1);
  expect(back).not.toHaveBeenCalled();
  // One press of Back leaves History; the guard's entry is not left behind.
  window.history.back();
  await waitFor(() => expect(window.location.search).toBe('?edit=7'));
  expect(window.history.state?.unsavedGuard).toBeFalsy();
});

test('discarding a changed edit ends on History and stays there (#763)', async () => {
  const api = await changeAnEdit();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
  expect(await screen.findByRole('heading', { level: 1, name: 'History' })).toBeInTheDocument();
  await settled();
  expect(window.location.pathname + window.location.search).toBe('/history');
  expect(api.sent).toEqual([]);
});

test('the Study log menu link asks before it drops a changed edit (#763)', async () => {
  await changeAnEdit();
  const link = () =>
    within(screen.getByRole('navigation', { name: 'Main menu' })).getByRole('link', {
      name: 'Study log',
    });
  fireEvent.click(link());
  fireEvent.click(
    within(await screen.findByRole('dialog', { name: 'Leave without saving?' })).getByRole(
      'button',
      { name: 'Stay' },
    ),
  );
  expect(window.location.search).toBe('?edit=7');
  expect(screen.getByLabelText<HTMLTextAreaElement>('Memo').value).toBe('matrix and vectors');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(link());
  fireEvent.click(await screen.findByRole('button', { name: 'Leave' }));
  expect(await screen.findByRole('heading', { name: 'Add a study log' })).toBeInTheDocument();
  await settled();
  expect(window.location.pathname + window.location.search).toBe('/');
});

// Chooses a page in the search dialog.
async function searchFor(page: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Search this app' }));
  fireEvent.change(await screen.findByRole('combobox', { name: 'Search this app' }), {
    target: { value: page },
  });
  fireEvent.click(await screen.findByRole('option', { name: page }));
}

test('staying after a search result keeps the changed edit and the page (#806)', async () => {
  await changeAnEdit();
  await searchFor('Reviews');
  const question = await screen.findByRole('dialog', { name: 'Leave without saving?' });
  expect(window.location.search).toBe('?edit=7');
  fireEvent.click(within(question).getByRole('button', { name: 'Stay' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await settled();
  expect(window.location.pathname + window.location.search).toBe('/?edit=7');
  expect(screen.getByLabelText<HTMLTextAreaElement>('Memo').value).toBe('matrix and vectors');
  // The form is still guarded.
  await searchFor('Reviews');
  expect(await screen.findByRole('dialog', { name: 'Leave without saving?' })).toBeInTheDocument();
});

test('a search result opens after Leave, and the page stays open (#763, #806)', async () => {
  await changeAnEdit();
  await searchFor('Reviews');
  fireEvent.click(await screen.findByRole('button', { name: 'Leave' }));
  expect(await screen.findByRole('heading', { level: 1, name: 'Reviews' })).toBeInTheDocument();
  await settled();
  expect(window.location.pathname).toBe('/reviews');
  // Nothing is unsaved here, so the next result opens at once.
  await searchFor('Study log');
  expect(await screen.findByRole('heading', { level: 1, name: 'Study log' })).toBeInTheDocument();
});

test('the old stats address goes to the dashboard', async () => {
  server({ body: { today: '2026-10-26' } });
  window.history.replaceState(null, '', '/stats');
  render(<App />);
  expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
  expect(window.location.pathname).toBe('/dashboard');
});

test('the old Week and 12 weeks addresses open those views of the Dashboard (#504)', async () => {
  server({ body: { today: '2026-10-26' } });
  for (const [old, view, region] of [
    ['/week', 'week', 'Days of the week'],
    ['/twelve-weeks', 'twelve-weeks', 'Last 12 weeks'],
  ]) {
    window.history.replaceState(null, '', old);
    const { unmount } = render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
    expect([window.location.pathname, window.location.search]).toEqual([
      '/dashboard',
      `?view=${view}`,
    ]);
    expect(await screen.findByRole('region', { name: region! })).toBeInTheDocument();
    unmount();
  }
});

test('the Dashboard switches between the overview, Week and 12 weeks and keeps the view in the address', async () => {
  server({ body: { today: '2026-10-26' } });
  window.history.replaceState(null, '', '/dashboard');
  render(<App />);
  const views = await screen.findByRole('radiogroup', { name: 'Dashboard view' });
  const pressed = () =>
    within(views)
      .getAllByRole('radio')
      .filter((item) => item.getAttribute('aria-checked') === 'true')
      .map((item) => item.textContent);
  expect(pressed()).toEqual(['Overview']);
  fireEvent.click(within(views).getByRole('radio', { name: 'Week' }));
  expect(await screen.findByRole('region', { name: 'Days of the week' })).toBeInTheDocument();
  expect(window.location.search).toBe('?view=week');
  expect(pressed()).toEqual(['Week']);
  fireEvent.click(within(views).getByRole('radio', { name: '12 weeks' }));
  expect(await screen.findByRole('region', { name: 'Last 12 weeks' })).toBeInTheDocument();
  expect(window.location.search).toBe('?view=twelve-weeks');
  fireEvent.click(within(views).getByRole('radio', { name: 'Overview' }));
  await waitFor(() => expect(window.location.search).toBe(''));
  expect(screen.queryByRole('region', { name: 'Last 12 weeks' })).toBeNull();
  // An unknown view opens the overview.
  cleanup();
  window.history.replaceState(null, '', '/dashboard?view=nope');
  render(<App />);
  const again = await screen.findByRole('radiogroup', { name: 'Dashboard view' });
  expect(within(again).getByRole('radio', { name: 'Overview' })).toBeChecked();
});

test('every menu entry has its own icon', () => {
  server({ body: { today: '2026-10-26' } });
  render(<App />);
  const menu = screen.getByRole('navigation', { name: 'Main menu' });
  const icons = within(menu)
    .getAllByRole('link')
    .map((link) =>
      link
        .querySelector('svg')
        ?.getAttribute('class')
        ?.split(' ')
        .find((c) => c.startsWith('lucide-') && c !== 'lucide'),
    );
  expect(icons.every(Boolean)).toBe(true);
  expect(new Set(icons).size).toBe(icons.length);
});

test.each([
  ['/history', 'History'],
  ['/schedules', 'Schedules'],
  ['/reviews', 'Reviews'],
  ['/textbooks', 'Textbooks'],
  ['/coding', 'Algorithms'],
  ['/retrospectives', 'Retrospectives'],
  ['/dashboard', 'Dashboard'],
  ['/level', 'Level'],
  ['/settings', 'Settings'],
])('%s opens directly from its address', async (path, heading) => {
  server({ body: { today: '2026-10-26' } });
  window.history.pushState({}, '', path);
  render(<App />);
  expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
});
