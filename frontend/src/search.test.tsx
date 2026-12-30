import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, test } from 'vitest';

import { App } from './app';
import { fakeApi } from './test/fake-api';
import { render } from './test/render';

// #514: the top bar search finds this app's records and opens the screen of the one the owner picks.
const failing = { status: 500, body: { error: 'Test server' } };

test('a word from a saved record shows the record in the search and opens its screen', async () => {
  const api = fakeApi({
    'GET /api/health': { body: { today: '2026-11-10' } },
    'GET /api/search': {
      body: {
        results: [
          {
            title: 'Linear algebra',
            href: '/textbooks',
            kind: 'content',
            snippet: 'Textbook · Strang',
          },
        ],
      },
    },
    ...Object.fromEntries(
      [
        '/api/calendar-sync/status',
        '/api/reviews/today',
        '/api/reviews/today/count',
        '/api/study-logs/calendar',
        '/api/study-logs',
        '/api/textbooks',
      ].map((path) => [`GET ${path}`, failing]),
    ),
  });
  window.history.replaceState(null, '', '/');
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Search this app' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Search this app' }), {
    target: { value: 'algebra' },
  });
  const option = await screen.findByRole('option', { name: /Linear algebra/ }, { timeout: 2000 });
  expect(api.requests.map((r) => r.path)).toContain('/api/search?q=algebra');
  expect(option).toHaveTextContent('Textbook · Strang');
  expect(screen.getByRole('group', { name: 'Content' })).toBeInTheDocument();
  fireEvent.click(option);
  // The result opens once the search dialog has closed (#806).
  await waitFor(() => expect(window.location.pathname).toBe('/textbooks'));
});

test('the search marks the query words and remembers the opened search (#702)', async () => {
  fakeApi({
    'GET /api/health': { body: { today: '2026-11-10' } },
    'GET /api/search': {
      body: {
        results: [
          {
            title: 'Linear algebra',
            href: '/textbooks',
            kind: 'content',
            snippet: 'Textbook · Strang',
          },
        ],
      },
    },
    ...Object.fromEntries(
      [
        '/api/calendar-sync/status',
        '/api/reviews/today',
        '/api/reviews/today/count',
        '/api/study-logs/calendar',
        '/api/study-logs',
        '/api/textbooks',
      ].map((path) => [`GET ${path}`, failing]),
    ),
  });
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Search this app' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Search this app' }), {
    target: { value: 'algebra' },
  });
  const option = await screen.findByRole('option', { name: /Linear algebra/ }, { timeout: 2000 });
  expect(option.querySelector('mark')).toHaveTextContent('algebra');
  fireEvent.click(option);
  expect(window.localStorage.getItem('study-log:search')).toContain('algebra');
});
