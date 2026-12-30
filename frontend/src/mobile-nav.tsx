import { CalendarCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';

import { BottomTabBar, type BottomTabItem } from './components/layout/bottom-tab-bar';
import { MoreIcon } from './lib/icons';
import { CalendarIcon, DashboardIcon, DayLogIcon } from './lib/icons';
import { pages, routes } from './routes';
import { BottomSheet } from './ui-local/bottom-sheet';
import { useDueReviewCount } from './use-due-review-count';

// The pages with a tab; every other page in the route table opens from the More sheet.
const tabPaths: string[] = [pages.logs, pages.reviews, pages.schedules, pages.dashboard];
const morePages = routes.filter((route) => !tabPaths.includes(route.path));

// The phone navigation (#587): five tabs along the bottom, with the rest of the pages in a bottom sheet.
// It is hidden from md, where the shared sidebar shows every page.
export function MobileNav({ day }: { day?: string }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const { pathname } = useLocation();
  const dueReviews = useDueReviewCount(day);
  // Opening a page from the sheet closes it; so does any other change of page.
  useEffect(() => setMoreOpen(false), [pathname]);

  const moreActive = morePages.some(
    ({ path }) => pathname === path || pathname.startsWith(`${path}/`),
  );
  const tabs: BottomTabItem[] = [
    { label: 'Study log', icon: DayLogIcon, to: pages.logs },
    {
      label: 'Reviews',
      icon: CalendarCheck,
      to: pages.reviews,
      count: dueReviews,
      countLabel: 'due',
    },
    { label: 'Schedules', icon: CalendarIcon, to: pages.schedules },
    { label: 'Dashboard', icon: DashboardIcon, to: pages.dashboard },
  ];
  return (
    <div className="md:hidden">
      <BottomTabBar
        label="Main tabs"
        items={tabs}
        more={{
          icon: MoreIcon,
          always: true,
          active: moreActive || moreOpen,
          onClick: () => setMoreOpen(true),
        }}
        className="fixed inset-x-0 bottom-0 z-[var(--z-sticky)] md:hidden"
      />
      <BottomSheet
        open={moreOpen}
        onOpenChange={setMoreOpen}
        title="More"
        description="Other pages"
      >
        <nav aria-label="More pages">
          <ul className="flex flex-col gap-1 p-2">
            {morePages.map(({ path, title, icon: Icon }) => {
              const active = pathname === path || pathname.startsWith(`${path}/`);
              return (
                <li key={path}>
                  <Link
                    to={path}
                    aria-current={active ? 'page' : undefined}
                    className="flex min-h-12 items-center gap-3 rounded-md px-3 text-body-sm outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-[current=page]:bg-accent aria-[current=page]:font-medium"
                  >
                    <Icon className="size-4 shrink-0" aria-hidden />
                    {title}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </BottomSheet>
    </div>
  );
}
