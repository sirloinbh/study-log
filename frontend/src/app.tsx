// Installs the English required-field messages once for every form (#462).
import './validation-messages';

import { QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';

import { AppShell, type NavItem } from './components/layout/app-shell';
import { Toaster } from './components/ui/sonner';
import { useServiceDate } from './date';
import { FirstRunGuide } from './first-run-guide';
import { type Health, healthText, useHealth } from './health';
import { createQueryClient } from './lib/query';
import { MobileNav } from './mobile-nav';
import { preloadPages } from './pages';
import { ReviewBadge } from './review-badge';
import { pages, routes } from './routes';
import { searchContent } from './search-content';
import { AccountActions, SignInGate } from './sign-in';
import { askToLeave } from './ui-local/unsaved-sentinel';

// Main menu (LNB) items come from the route table.
const nav: NavItem[] = routes.map(({ path, title, icon }) => ({ to: path, label: title, icon }));

// Loads the other pages' chunks once the browser is idle, so opening one later is instant.
function usePreloadPages() {
  useEffect(() => {
    const run = () => void preloadPages();
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(run);
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(run, 1500);
    return () => window.clearTimeout(id);
  }, []);
}
// Page heading and server status. The body does not wait for /api/health: the service date comes
// from the client (date.ts), and the server status line retries by itself while the server is down.
// The body keeps the app's own styles (style.css, scoped to .legacy).
function Page({
  title,
  health,
  today,
  children,
}: {
  title: string;
  health: Health;
  today: string;
  children: (today: string) => ReactNode;
}) {
  return (
    <section aria-labelledby="page-title" className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 id="page-title">{title}</h1>
        {health.state === 'error' ? (
          <p role="alert" className="text-body-sm text-destructive">
            {healthText(health)}
          </p>
        ) : (
          <p role="status" className="text-caption text-muted-foreground">
            {healthText(health)}
          </p>
        )}
      </header>
      <div className="legacy">{children(today)}</div>
    </section>
  );
}

function AppBody() {
  const health = useHealth();
  const today = useServiceDate();
  usePreloadPages();
  return (
    <BrowserRouter>
      <SignInGate>
        <FirstRunGuide>
          <AppShell
            appName="Study Log"
            navigation="bottom-tabs"
            nav={nav}
            searchContent={searchContent}
            searchHighlight
            searchRecentKey="study-log:search"
            guardNavigation={askToLeave}
            actions={
              <>
                {/* On the phone the Reviews tab carries the count (#587). */}
                <span className="hidden md:contents">
                  <ReviewBadge to={pages.reviews} day={today} />
                </span>
                <AccountActions />
              </>
            }
          >
            <Routes>
              {routes.map(({ path, title, element, ownHeader }) => (
                <Route
                  key={path}
                  path={path}
                  element={
                    <>
                      {/* React puts it in the head, before the one of index.html (#777). */}
                      <title>{`${title} · Study Log`}</title>
                      {ownHeader ? (
                        element(today)
                      ) : (
                        <Page title={title} health={health} today={today}>
                          {element}
                        </Page>
                      )}
                    </>
                  }
                />
              ))}
              {/* The Week and 12 weeks pages became views of the Dashboard (#504). */}
              <Route
                path="/week"
                element={<Navigate to={`${pages.dashboard}?view=week`} replace />}
              />
              <Route
                path="/twelve-weeks"
                element={<Navigate to={`${pages.dashboard}?view=twelve-weeks`} replace />}
              />
              {/* The old address of the dashboard keeps working. */}
              <Route path="/stats" element={<Navigate to={pages.dashboard} replace />} />
              <Route path="*" element={<Navigate to={pages.logs} replace />} />
            </Routes>
          </AppShell>
          <MobileNav day={today} />
          <Toaster />
        </FirstRunGuide>
      </SignInGate>
    </BrowserRouter>
  );
}

// One query cache for the whole app (#287); a new App (a test render) starts with an empty one.
export function App() {
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <AppBody />
    </QueryClientProvider>
  );
}
