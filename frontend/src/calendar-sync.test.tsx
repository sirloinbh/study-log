import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, onTestFinished, test, vi } from 'vitest';

import { CalendarSync } from './calendar-sync';
import { findAlert } from './test/alert';
import { fakeApi } from './test/fake-api';
import { render } from './test/render';

const base = {
  configured: true,
  connected: false,
  calendarName: 'Study log',
  lastSyncedAt: null,
  lastError: null,
  events: 0,
  syncing: false,
  lastResult: null,
};

test('not set up on the server: says so and offers no button', async () => {
  fakeApi({ 'GET /api/calendar-sync/status': { body: { ...base, configured: false } } });
  render(<CalendarSync />);
  expect(await screen.findByText('Not set up on the server yet.')).toBeInTheDocument();
  expect(screen.queryByRole('button')).toBeNull();
});

test('connecting asks the server for the sign-in address and opens it', async () => {
  const go = vi.fn();
  const api = fakeApi({
    'GET /api/calendar-sync/status': { body: base },
    'POST /api/calendar-sync/connect': { body: { url: 'https://accounts.example/auth?x=1' } },
  });
  render(<CalendarSync go={go} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Connect Google Calendar' }));
  await waitFor(() => expect(go).toHaveBeenCalledWith('https://accounts.example/auth?x=1'));
  expect(api.sent).toEqual([{ method: 'POST', path: '/api/calendar-sync/connect' }]);
});

test('a failed connect request shows the server message', async () => {
  fakeApi({
    'GET /api/calendar-sync/status': { body: base },
    'POST /api/calendar-sync/connect': {
      status: 503,
      body: { error: 'Google sync is not set up' },
    },
  });
  render(<CalendarSync go={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Connect Google Calendar' }));
  expect(await findAlert()).toHaveTextContent('Google sync is not set up');
});

test('when connected it shows the state, follows a sync it started and reports the counts', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 200 });
  onTestFinished(() => void vi.useRealTimers());
  let reads = 0;
  const before = { ...base, connected: true, events: 1, lastSyncedAt: '2026-11-24T01:00:00Z' };
  const api = fakeApi({
    'GET /api/calendar-sync/status': () => {
      reads++;
      if (reads === 1) return { body: before };
      if (reads < 4) return { body: { ...before, syncing: true } };
      const lastResult = { created: 2, updated: 1, removed: 0 };
      return { body: { ...before, lastSyncedAt: '2026-11-24T02:00:00Z', lastResult } };
    },
    'POST /api/calendar-sync/sync': { status: 202, body: { syncing: true } },
  });
  render(<CalendarSync />);
  expect(await screen.findByText(/1 event on it/)).toBeInTheDocument();
  // #536: the service date style in Asia/Seoul (01:00 UTC is 10:00 in Seoul), not the browser locale.
  expect(screen.getByText(/1 event on it/)).toHaveTextContent('Last synced 2026-11-24 10:00.');
  fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));
  expect(await screen.findByText(/Syncing…/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Disconnect' })).toBeDisabled();
  expect(await screen.findByText('Synced: 2 added, 1 moved, 0 removed')).toBeInTheDocument();
  expect(screen.getByText(/1 event on it/)).toHaveTextContent('Last synced 2026-11-24 11:00.');
  expect(api.sent).toEqual([{ method: 'POST', path: '/api/calendar-sync/sync' }]);
});

test('a sync that ends without an outcome is reported, and so is the same failure again', async () => {
  const before = { ...base, connected: true, lastSyncedAt: '2026-11-24T01:00:00Z' };
  let status: Record<string, unknown> = before;
  fakeApi({
    'GET /api/calendar-sync/status': () => ({ body: status }),
    'POST /api/calendar-sync/sync': { status: 202, body: { syncing: true } },
  });
  render(<CalendarSync />);
  fireEvent.click(await screen.findByRole('button', { name: 'Sync now' }));
  expect(await screen.findByText(/^The sync stopped before it finished/)).toBeInTheDocument();
  status = { ...before, lastError: 'Google is down' };
  fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));
  expect(await screen.findByText('The last sync failed: Google is down')).toBeInTheDocument();
  expect(screen.queryByText(/^The sync stopped/)).toBeNull();
});

test('the last failure is shown as an alert', async () => {
  fakeApi({
    'GET /api/calendar-sync/status': {
      body: {
        ...base,
        connected: true,
        lastError: 'Google refused the saved sign-in. Connect again',
      },
    },
  });
  render(<CalendarSync />);
  expect(await findAlert()).toHaveTextContent('Connect again');
});

test('disconnecting asks first, then removes the connection', async () => {
  let connected = true;
  const api = fakeApi({
    'GET /api/calendar-sync/status': () => ({ body: { ...base, connected } }),
    'DELETE /api/calendar-sync': () => {
      connected = false;
      return { status: 204 };
    },
  });
  render(<CalendarSync />);
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }));
  const dialog = await screen.findByRole('dialog');
  expect(api.sent).toEqual([]);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
  expect(
    await screen.findByRole('button', { name: 'Connect Google Calendar' }),
  ).toBeInTheDocument();
  expect(api.sent).toEqual([{ method: 'DELETE', path: '/api/calendar-sync' }]);
});

test('after connecting, the first sync is followed to its end', async () => {
  let reads = 0;
  fakeApi({
    'GET /api/calendar-sync/status': () =>
      ++reads === 1
        ? { body: { ...base, connected: true, syncing: true } }
        : {
            body: {
              ...base,
              connected: true,
              events: 3,
              lastSyncedAt: '2026-11-24T01:00:00Z',
              lastResult: { created: 3, updated: 0, removed: 0 },
            },
          },
  });
  render(<CalendarSync search="?calendar=connected" />);
  expect(await screen.findByText(/^Connected\. Your schedule/)).toBeInTheDocument();
  expect(
    await screen.findByText('Synced: 3 added, 0 moved, 0 removed', undefined, { timeout: 4000 }),
  ).toBeInTheDocument();
});

test('the page after Google sign-in reports how it went', async () => {
  fakeApi({ 'GET /api/calendar-sync/status': { body: { ...base, connected: true } } });
  render(<CalendarSync search="?calendar=connected" />);
  expect(await screen.findByText(/^Connected\. Your schedule/)).toBeInTheDocument();
});
