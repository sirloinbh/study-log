import { fireEvent, render, screen } from '@testing-library/react';
import { CalendarCheck } from 'lucide-react';
import { MemoryRouter } from 'react-router';
import { expect, test, vi } from 'vitest';

import { MoreIcon } from '../lib/icons';
import { BottomTabBar } from './bottom-tab-bar';

test('marks the tab of the current page and its sub-pages with aria-current', () => {
  render(
    <MemoryRouter initialEntries={['/reviews/5']}>
      <BottomTabBar
        items={[
          { key: 'home', label: 'Home', icon: CalendarCheck, to: '/' },
          { key: 'reviews', label: 'Reviews', icon: CalendarCheck, to: '/reviews' },
        ]}
      />
    </MemoryRouter>,
  );
  expect(screen.getByRole('link', { name: 'Reviews' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
});

test('speaks the badge count in the tab name and runs a button tab', () => {
  const onClick = vi.fn();
  render(
    <MemoryRouter>
      <BottomTabBar
        items={[
          { key: 'reviews', label: 'Reviews', icon: CalendarCheck, to: '/reviews', badge: 3 },
          { key: 'more', label: 'More', icon: MoreIcon, onClick },
        ]}
      />
    </MemoryRouter>,
  );
  expect(screen.getByRole('link', { name: 'Reviews, 3 due' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  expect(onClick).toHaveBeenCalled();
});
