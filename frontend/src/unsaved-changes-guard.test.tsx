import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { expect, test } from 'vitest';

import { UnsavedChangesGuard } from './unsaved-changes-guard';

const app = (dirty: boolean) => (
  <MemoryRouter>
    <UnsavedChangesGuard dirty={dirty} />
    <Link to="/other">Elsewhere</Link>
    <Routes>
      <Route path="/other" element={<p>Other page</p>} />
      <Route path="*" element={<p>Form page</p>} />
    </Routes>
  </MemoryRouter>
);

test('a clean form lets a link through', () => {
  render(app(false));
  fireEvent.click(screen.getByRole('link', { name: 'Elsewhere' }));
  expect(screen.getByText('Other page')).toBeInTheDocument();
});

test('typed text opens the confirmation; Stay keeps the page, Leave goes on', async () => {
  render(app(true));
  fireEvent.click(screen.getByRole('link', { name: 'Elsewhere' }));
  expect(await screen.findByRole('dialog', { name: 'Leave without saving?' })).toBeInTheDocument();
  expect(screen.getByText('Form page')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Stay' }));
  expect(screen.getByText('Form page')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('link', { name: 'Elsewhere' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Leave' }));
  expect(await screen.findByText('Other page')).toBeInTheDocument();
});

// jsdom has a real history, so Back can be pressed with `history.back()`.
const guardState = () =>
  (window.history.state as { unsavedGuard?: boolean } | null)?.unsavedGuard === true;

test('Back with typed text opens the confirmation; Stay keeps the page and the guard (#660)', async () => {
  window.history.pushState(null, '', '/form');
  const view = render(app(true));
  expect(guardState()).toBe(true);
  const before = window.history.length;
  window.history.back();
  expect(await screen.findByRole('dialog', { name: 'Leave without saving?' })).toBeInTheDocument();
  expect(window.location.pathname).toBe('/form');
  fireEvent.click(screen.getByRole('button', { name: 'Stay' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  // The guard is back on top, so a second Back asks again.
  expect(guardState()).toBe(true);
  expect(window.history.length).toBe(before);
  view.unmount();
});

test('Back with typed text and Leave goes to the page before (#660)', async () => {
  window.history.pushState(null, '', '/earlier');
  window.history.pushState(null, '', '/form');
  render(app(true));
  window.history.back();
  fireEvent.click(await screen.findByRole('button', { name: 'Leave' }));
  await waitFor(() => expect(window.location.pathname).toBe('/earlier'));
});

test('a form that turns clean takes the guard off, so Back needs one press (#660)', async () => {
  window.history.pushState(null, '', '/earlier');
  window.history.pushState(null, '', '/form');
  const view = render(app(true));
  expect(guardState()).toBe(true);
  view.rerender(app(false));
  await waitFor(() => expect(guardState()).toBe(false));
  window.history.back();
  await waitFor(() => expect(window.location.pathname).toBe('/earlier'));
  expect(screen.queryByRole('dialog')).toBeNull();
});

// A guard of an earlier test may still be going back, and a hash link is reported a moment later.
const settled = () => new Promise((resolve) => setTimeout(resolve, 50));

test('a link to the same page with another search part asks (#763)', async () => {
  await settled();
  window.history.pushState(null, '', '/form?edit=7');
  render(
    <MemoryRouter>
      <UnsavedChangesGuard dirty />
      <a href="/form">New form</a>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('link', { name: 'New form' }));
  expect(await screen.findByRole('dialog', { name: 'Leave without saving?' })).toBeInTheDocument();
});

test('a hash link such as the skip link does not ask, and Back still does (#763)', async () => {
  await settled();
  window.history.pushState(null, '', '/form');
  render(
    <MemoryRouter>
      <UnsavedChangesGuard dirty />
      <a href="#main">Skip</a>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('link', { name: 'Skip' }));
  await settled();
  expect(window.location.hash).toBe('#main');
  expect(screen.queryByRole('dialog')).toBeNull();
  // The first Back only takes the hash off; the next one would leave.
  window.history.back();
  await waitFor(() => expect(window.location.hash).toBe(''));
  await settled();
  expect(screen.queryByRole('dialog')).toBeNull();
  window.history.back();
  expect(await screen.findByRole('dialog', { name: 'Leave without saving?' })).toBeInTheDocument();
  expect(window.location.pathname).toBe('/form');
});

test('Back asks on a page reached through a guard entry left in the history (#763)', async () => {
  window.history.pushState(null, '', '/earlier');
  // What a navigation made by code leaves behind: the guard entry of a form that is gone.
  window.history.pushState({ unsavedGuard: true }, '', '/form');
  render(app(true));
  window.history.back();
  expect(await screen.findByRole('dialog', { name: 'Leave without saving?' })).toBeInTheDocument();
  expect(window.location.pathname).toBe('/form');
});
