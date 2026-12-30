import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { FirstRunGuide, SKIPPED_KEY } from './first-run-guide';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const answer = (saved: boolean, status = 200) =>
  new Response(
    JSON.stringify({
      settings: { timeZone: 'Asia/Seoul', weightUnit: 'kg', currency: 'KRW' },
      saved,
    }),
    { status },
  );

test('a user with saved settings keeps the app, with no guide', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer(true)));
  render(<FirstRunGuide>the app</FirstRunGuide>);
  expect(screen.getByText('the app')).toBeInTheDocument();
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  expect(screen.getByText('the app')).toBeInTheDocument();
});

test('a user with nothing saved sees the guide, then the form, and saving opens the app', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(answer(false))
    .mockResolvedValueOnce(answer(true));
  vi.stubGlobal('fetch', fetchMock);
  render(<FirstRunGuide>the app</FirstRunGuide>);
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Welcome to Study Log' }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Get started' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
  expect(await screen.findByText('the app')).toBeInTheDocument();
  expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: 'PUT' });
});

test('skipping is remembered in this browser', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer(false)));
  render(<FirstRunGuide>the app</FirstRunGuide>);
  fireEvent.click(await screen.findByRole('button', { name: 'Skip for now' }));
  expect(await screen.findByText('the app')).toBeInTheDocument();
  expect(localStorage.getItem(SKIPPED_KEY)).toBe('1');
});

test('a failed load never blocks the app', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer(false, 500)));
  render(<FirstRunGuide>the app</FirstRunGuide>);
  await waitFor(() => expect(screen.getByText('the app')).toBeInTheDocument());
});

test('a person with saved settings does not load the screens of the guide', async () => {
  const loaded = vi.fn();
  vi.doMock('./first-run-screens', () => {
    loaded();
    return { FirstRunScreens: () => 'the guide' };
  });
  vi.resetModules();
  const { FirstRunGuide: Guide } = await import('./first-run-guide');
  const fetchMock = vi.fn().mockResolvedValue(answer(true));
  vi.stubGlobal('fetch', fetchMock);
  const { unmount } = render(<Guide>the app</Guide>);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(loaded).not.toHaveBeenCalled();
  unmount();

  fetchMock.mockResolvedValue(answer(false));
  render(<Guide>the app</Guide>);
  expect(await screen.findByText('the guide')).toBeInTheDocument();
  expect(loaded).toHaveBeenCalledTimes(1);
  vi.doUnmock('./first-run-screens');
});

test('the app stays open when the screens of the guide cannot be loaded', async () => {
  vi.doMock('./first-run-screens', () => {
    throw new Error('the chunk is gone');
  });
  vi.resetModules();
  const { FirstRunGuide: Guide } = await import('./first-run-guide');
  const fetchMock = vi.fn().mockResolvedValue(answer(false));
  vi.stubGlobal('fetch', fetchMock);
  render(<Guide>the app</Guide>);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.getByText('the app')).toBeInTheDocument();
  vi.doUnmock('./first-run-screens');
});
