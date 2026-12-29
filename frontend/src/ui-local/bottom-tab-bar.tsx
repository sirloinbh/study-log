// Local version of the bottom-tab-bar pattern. It stays because the shared BottomTabBar has no badge with a spoken count and no button tab with its own active state (sirloinbh/design-system#460).
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router';

import { cn } from '../lib/utils';
import { safeAreaBottomClass } from './safe-area';

export type TabItem = {
  key: string;
  label: string;
  icon: LucideIcon;
  // Link target. A tab without one is a button (use `onClick`), such as "More".
  to?: string;
  onClick?: () => void;
  // The tab is the current one also on these paths and below them.
  activePaths?: string[];
  // A small badge, such as a count. 0 or undefined shows none.
  badge?: number;
  // Marks a button tab as the current one (for example while its sheet is open).
  active?: boolean;
};

const isUnder = (pathname: string, path: string) =>
  path === '/' ? pathname === '/' : pathname === path || pathname.startsWith(`${path}/`);

const tabClass = (active: boolean) =>
  cn(
    'relative flex min-h-14 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 px-1 text-caption outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring/50',
    active ? 'font-medium text-primary' : 'text-muted-foreground',
  );

function TabContent({ item }: { item: TabItem }) {
  const Icon = item.icon;
  return (
    <>
      <span className="relative">
        <Icon className="size-5" aria-hidden />
        {item.badge ? (
          <span
            aria-hidden
            className="absolute -top-1.5 -right-3 min-w-5 rounded-full bg-destructive px-1 text-center text-caption leading-4 text-white"
          >
            {item.badge}
          </span>
        ) : null}
      </span>
      {item.label}
    </>
  );
}

// A fixed bar of up to five tabs for the phone (hidden from md, where the sidebar takes over).
export function BottomTabBar({ items, label = 'Main tabs' }: { items: TabItem[]; label?: string }) {
  const { pathname } = useLocation();
  return (
    <nav
      aria-label={label}
      className={cn(
        'fixed inset-x-0 bottom-0 z-[var(--z-sticky)] border-t bg-background md:hidden',
        safeAreaBottomClass,
      )}
    >
      <ul className="flex">
        {items.map((item) => {
          const active =
            item.active ??
            (item.to !== undefined &&
              [item.to, ...(item.activePaths ?? [])].some((path) => isUnder(pathname, path)));
          // The count is spoken as part of the tab name, since the visual badge is hidden from assistive technology.
          const name: ReactNode = item.badge ? `${item.label}, ${item.badge} due` : undefined;
          return (
            <li key={item.key} className="flex flex-1">
              {item.to !== undefined ? (
                <Link
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  aria-label={typeof name === 'string' ? name : undefined}
                  className={tabClass(active)}
                >
                  <TabContent item={item} />
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={item.onClick}
                  aria-haspopup="dialog"
                  aria-label={typeof name === 'string' ? name : undefined}
                  className={tabClass(active)}
                >
                  <TabContent item={item} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
