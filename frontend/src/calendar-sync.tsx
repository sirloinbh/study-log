import { useEffect, useState } from 'react';

import { BusyButton } from './components/busy-button/busy-button';
import { LoadingRegion } from './components/load-state/load-state';
import { Button } from './components/ui/button';
import { ConfirmDialog } from './components/ui/confirm-dialog';
import { Notice } from './components/ui/notice';
import { serviceDateTime } from './date';
import type { RequestError } from './lib/api';
import { noticeOf } from './lib/notice-of';
import { apiKey, useApiMutation, useApiQuery } from './lib/query';

type SyncStatus = {
  configured: boolean;
  connected: boolean;
  calendarName: string;
  lastSyncedAt: string | null;
  lastError: string | null;
  events: number;
  // A sync is running or about to start.
  syncing: boolean;
  lastResult: { created: number; updated: number; removed: number } | null;
};

const path = '/api/calendar-sync';
const pollMs = 2000;

// What to say when a sync has ended. A failure is on the page already, as the last error.
function outcomeOf(status: SyncStatus, before: string | null) {
  if (!status.connected || status.lastError) return undefined;
  if (status.lastSyncedAt === before)
    return { kind: 'alert' as const, text: 'The sync stopped before it finished. Try again' };
  const { created, updated, removed } = status.lastResult ?? {};
  const text =
    created === undefined
      ? 'Synced'
      : `Synced: ${created} added, ${updated} moved, ${removed} removed`;
  return { kind: 'status' as const, text };
}

// What the page said when Google sent the browser back from sign-in (see the callback route).
const returned: Record<string, { kind: 'status' | 'alert'; text: string }> = {
  connected: { kind: 'status', text: 'Connected. Your schedule and reviews are syncing' },
  declined: { kind: 'alert', text: 'Google sign-in was cancelled, so nothing was connected' },
  failed: { kind: 'alert', text: 'Connecting to Google did not work. Try again' },
};

// Google Calendar sync (#366): one way, from this app to a "Study log" calendar. Schedule days and
// review due dates become all-day events that move or disappear when the app changes them; nothing is
// read back from Google. `go` opens Google's sign-in page (the browser leaves the app for it).
//
// A sync runs on the server after the request has been answered (#781), so the page asks for the status until it ends.
export function CalendarSync({
  go = (url: string) => window.location.assign(url),
  search = window.location.search,
}: {
  go?: (url: string) => void;
  search?: string;
}) {
  const query = useApiQuery<SyncStatus>(apiKey(path, 'status'), `${path}/status`, { staleTime: 0 });
  const status = query.data;
  const [notice, setNotice] = useState<{ kind: 'status' | 'alert'; text: string } | undefined>(
    () => returned[new URLSearchParams(search).get('calendar') ?? ''],
  );
  // The sync being followed, with the last sync time from before it.
  const [following, setFollowing] = useState<{ before: string | null }>();
  const invalidate = [apiKey(path, 'status')];
  const connect = useApiMutation<{ url: string }>(() => ({ path: `${path}/connect` }));
  const sync = useApiMutation<unknown>(() => ({ path: `${path}/sync` }), { invalidate });
  const disconnect = useApiMutation<unknown>(() => ({ path, method: 'DELETE' }), { invalidate });
  const syncing = following !== undefined || status?.syncing === true;
  const busy = syncing || [connect, sync, disconnect].some((mutation) => mutation.isPending);

  // `isError` keeps the last status, which says nothing about the sync now: ask again.
  const { refetch, isError } = query;
  useEffect(() => {
    if (!status || sync.isPending) return;
    if (status.syncing && !following) setFollowing({ before: status.lastSyncedAt });
    if (!syncing) return;
    if (status.syncing || isError) {
      const timer = setInterval(() => void refetch(), pollMs);
      return () => clearInterval(timer);
    }
    setFollowing(undefined);
    setNotice(outcomeOf(status, following!.before));
  }, [status, following, syncing, isError, sync.isPending, refetch]);

  const run = async (work: () => Promise<unknown>, done?: string) => {
    setNotice(undefined);
    try {
      await work();
      if (done) setNotice({ kind: 'status', text: done });
    } catch (error) {
      setNotice({ kind: 'alert', text: (error as RequestError).message });
      void query.refetch();
    }
  };

  return (
    <section className="card" aria-label="Google Calendar">
      <h2>Google Calendar</h2>
      {query.isError && !status ? (
        <p role="alert" className="error">
          Could not load the sync status: {query.error?.message}
        </p>
      ) : status === undefined ? (
        <LoadingRegion label="Loading the sync status" shape="card" />
      ) : !status.configured && !status.connected ? (
        <p className="status">Not set up on the server yet.</p>
      ) : status.connected ? (
        <>
          <p>
            Connected to the “{status.calendarName}” calendar. {status.events} event
            {status.events === 1 ? '' : 's'} on it.{' '}
            {syncing
              ? 'Syncing…'
              : status.lastSyncedAt
                ? `Last synced ${serviceDateTime(status.lastSyncedAt)}.`
                : 'Not synced yet.'}
          </p>
          {status.lastError && !syncing && (
            <p role="alert" className="error">
              The last sync failed: {status.lastError}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <BusyButton
              type="button"
              busy={syncing || sync.isPending}
              disabled={busy && !syncing && !sync.isPending}
              onClick={() =>
                void run(async () => {
                  const before = status.lastSyncedAt;
                  await sync.mutateAsync();
                  setFollowing({ before });
                })
              }
            >
              Sync now
            </BusyButton>
            <ConfirmDialog
              title="Disconnect Google Calendar?"
              description="The app stops syncing and Google access is revoked. The “Study log” calendar and its events stay in Google; delete them there if you want them gone."
              confirmLabel="Disconnect"
              onConfirm={() => run(() => disconnect.mutateAsync(), 'Disconnected')}
              trigger={
                <Button type="button" variant="outline" disabled={busy}>
                  Disconnect
                </Button>
              }
            />
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const { url } = await connect.mutateAsync();
                go(url);
              })
            }
          >
            Connect Google Calendar
          </Button>
        </div>
      )}
      <Notice notice={noticeOf(notice)} />
    </section>
  );
}
