import React, { useEffect, useRef, useState } from 'react';

import { Calendar } from './calendar';
import { BusyButton } from './components/busy-button/busy-button';
import { LoadingRegion } from './components/load-state/load-state';
import { EmptyState } from './components/ui/empty-state';
import { Notice } from './components/ui/notice';
import type { RequestError } from './lib/api';
import { noticeOf } from './lib/notice-of';
import { apiKey, useApiMutation, useApiQuery } from './lib/query';
import { useRefreshDueReviews } from './review-keys';
import { StudyLogActions, StudyLogItem } from './study-log-item';
import { useRefreshStudyLogs } from './study-log-keys';
import { StudyLogSearch } from './study-log-search';
import type { StudyLog } from './study-logs-data';
import type { Textbook } from './textbook';
import { useActionBusy } from './use-action-busy';

// The lists of this page that a log can be edited and deleted from (#774), with the heading that gets the focus once a
// log is gone from it.
const headings = {
  recent: 'study-log-list',
  search: 'study-log-search-heading',
  calendar: 'study-calendar-day',
} as const;
type Place = keyof typeof headings;

// `place` is the list the message is about; it shows there, because the lists are far apart on the page.
type Notice = { kind: 'status' | 'alert'; text: string; place: Place } | undefined;

// Load more adds a step up to the most the API gives at once. Older logs are found with the search and the calendar.
const recentStep = 20;
const recentMost = 100;

// The History page (#478): the recent logs, the study log search and the calendar, each with edit and delete. Editing a log opens the Study log page form with that log (`onEdit` gets its id).
// Each delete attempt refreshes the due-review badge, since it can change which reviews are due.
export function StudyHistory({
  today,
  notice: arrived,
  onEdit,
}: {
  today: string;
  // A status to show on arrival, such as "Updated" after saving an edit on the Study log page.
  notice?: string | undefined;
  onEdit: (id: number) => void;
}) {
  const [notice, setNotice] = useState<Notice>(
    arrived ? { kind: 'status', text: arrived, place: 'recent' } : undefined,
  );
  // One request at a time: action buttons are disabled while a delete is pending.
  const { busy, run } = useActionBusy();
  // The Delete button that was pressed.
  const [deletingId, setDeletingId] = useState<string | undefined>(undefined);
  const refreshDue = useRefreshDueReviews();

  // The element to focus once the delete flow has re-rendered and the buttons are enabled again:
  // the confirm button, the delete button after a cancel, or the list heading once the entry is
  // gone (#65). Without it focus falls to the page when the focused button is swapped out.
  const [wantFocus, setWantFocus] = useState<string>();
  useEffect(() => {
    if (!wantFocus || busy) return;
    setWantFocus(undefined);
    document.getElementById(wantFocus)?.focus?.();
  }, [wantFocus, busy]);

  // The recent list. A failed refresh keeps whatever list is on screen and only reports that it could not
  // be refreshed; the error is hidden while a retry runs.
  const reloadAll = useRefreshStudyLogs();
  const [limit, setLimit] = useState(recentStep);
  const recent = useApiQuery<{ studyLogs: StudyLog[] }>(
    apiKey('/api/study-logs', 'recent', limit),
    `/api/study-logs?limit=${limit}`,
  );
  // The shorter list stays on the page while the longer one loads, or when it cannot be loaded.
  const lastLogs = useRef<StudyLog[] | undefined>(undefined);
  if (recent.data) lastLogs.current = recent.data.studyLogs;
  const logs = recent.data?.studyLogs ?? lastLogs.current;
  const loadError = recent.isFetching ? undefined : recent.error?.message;

  // Textbooks for the search filter. Without them the filter simply has no choices.
  const textbooksQuery = useApiQuery<{ textbooks: Textbook[] }>(
    apiKey('/api/textbooks'),
    '/api/textbooks',
  );
  const textbooks = textbooksQuery.data?.textbooks ?? [];

  const deleteLog = useApiMutation<unknown, number>((id) => ({
    path: `/api/study-logs/${id}`,
    method: 'DELETE',
  }));

  const remove = async (id: number, place: Place, deleteId: string) => {
    await run('delete', async () => {
      try {
        await deleteLog.mutateAsync(id);
        setNotice({ kind: 'status', text: 'Deleted', place });
        reloadAll();
        setWantFocus(headings[place]);
      } catch (error) {
        setNotice({ kind: 'alert', text: (error as RequestError).message, place });
        // The log may have been deleted elsewhere; show the server's current list.
        reloadAll();
        // Already gone elsewhere: like a delete. Otherwise the entry stays with its delete button.
        setWantFocus((error as RequestError).status === 404 ? headings[place] : deleteId);
      } finally {
        setDeletingId(undefined);
        refreshDue();
      }
    });
  };

  const actionsOf = (log: StudyLog, place: Place) => {
    const deleteId = `study-log-delete-${place}-${log.id}`;
    return {
      log,
      deleteId,
      confirming: deletingId === deleteId,
      busy,
      onEdit: () => onEdit(log.id),
      onAskDelete: () => setDeletingId(deleteId),
      onCancelDelete: () => {
        setDeletingId(undefined);
        setWantFocus(deleteId);
      },
      onDelete: () => remove(log.id, place, deleteId),
    };
  };
  const noticeAt = (place: Place) => noticeOf(notice?.place === place ? notice : undefined);

  return (
    <div className="study-logs">
      <section className="card">
        <h2 id={headings.recent} tabIndex={-1}>
          Recent logs
        </h2>
        <Notice notice={noticeAt('recent')} />
        {loadError && (
          <p role="alert" className="error">
            Could not load the recent logs: {loadError}
          </p>
        )}
        {logs === undefined ? (
          !loadError && <LoadingRegion label="Loading the recent logs" />
        ) : logs.length === 0 ? (
          <EmptyState
            title="No study logs yet"
            description="Log your first study session on the Log page and it shows up here."
            headingLevel="h3"
          />
        ) : (
          <>
            <ul className="log-list">
              {logs.map((log) => (
                <StudyLogItem key={log.id} {...actionsOf(log, 'recent')} />
              ))}
            </ul>
            {logs.length >= recentMost ? (
              <p className="status mt-3">Find older logs with the search or the calendar below.</p>
            ) : (
              // A full list may have more after it. While the longer one loads, the shorter one is on the page.
              logs.length >= recentStep &&
              (logs.length >= limit || recent.data === undefined) && (
                <BusyButton
                  busy={recent.isFetching && recent.data === undefined}
                  type="button"
                  variant="outline"
                  className="mt-3"
                  onClick={() =>
                    // After a failed load the same press tries the same length again.
                    recent.data === undefined
                      ? void recent.refetch()
                      : setLimit(Math.min(limit + recentStep, recentMost))
                  }
                >
                  Load more
                </BusyButton>
              )
            )}
          </>
        )}
      </section>
      <StudyLogSearch
        textbooks={textbooks}
        headingId={headings.search}
        notice={noticeAt('search')}
        actions={(log) => <StudyLogActions {...actionsOf(log, 'search')} />}
      />
      <Calendar
        today={today}
        headingId={headings.calendar}
        notice={noticeAt('calendar')}
        actions={(log) => <StudyLogActions {...actionsOf(log, 'calendar')} />}
      />
    </div>
  );
}
