import React, { type ReactNode, useEffect, useRef, useState } from 'react';

import { BusyButton } from './components/busy-button/busy-button';
import { RecentSearches } from './components/search-assist/recent-searches';
import { SearchTermHighlight } from './components/search-assist/search-term-highlight';
import { useRecentSearches } from './components/search-assist/use-recent-searches';
import { Input } from './components/ui/input';
import { NativeSelect } from './components/ui/native-select';
import { Notice } from './components/ui/notice';
import { apiKey, useApiQuery } from './lib/query';
import type { NoticeValue } from './lib/use-notice';
import { DateInput } from './picker-fields';
import {
  emptySearch,
  formatMinutes,
  statusLabels,
  studiedLabel,
  type StudyLog,
  type StudyLogSearch as Search,
  studyLogSearchPath,
} from './study-logs-data';
import type { Textbook } from './textbook';
import { NoResults } from './ui-local/no-results';
import { setQueryParams } from './ui-local/search-filters';
import { useActionBusy } from './use-action-busy';

// Searching past study logs (#18) by words in the memo, a date range and a
// textbook. The conditions are kept in the address (#593), so a reload or a shared link searches again,
// and the recent terms are offered while the box is empty. Matches are marked. The shown results are searched again when study log queries are
// invalidated (a save or a delete).
const recentKey = 'study-log:recent-searches';

// The conditions in the address: ?q=...&from=...&to=...&book=...
function searchFromAddress(): Search {
  const params = new URLSearchParams(window.location.search);
  return {
    q: params.get('q') ?? '',
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
    textbookId: params.get('book') ?? '',
  };
}

const isEmpty = (search: Search) =>
  !search.q.trim() && !search.from && !search.to && !search.textbookId;

export function StudyLogSearch({
  textbooks,
  headingId,
  notice,
  actions,
}: {
  textbooks: Textbook[];
  /** The id of the heading over the logs, which gets the focus after a delete. */
  headingId?: string | undefined;
  /** What a delete made from this list did. */
  notice?: NoticeValue | undefined;
  /** The edit and delete buttons of a log. */
  actions?: ((log: StudyLog) => ReactNode) | undefined;
}) {
  const [search, setSearch] = useState<Search>(() => {
    const fromAddress = searchFromAddress();
    return isEmpty(fromAddress) ? emptySearch() : fromAddress;
  });
  // The words the shown results were found with, which are the ones marked in them.
  const [found, setFound] = useState(() => search.q.trim());
  const recent = useRecentSearches(recentKey);
  // The search submitted last, as its request path. Its answer is cached under that path, so a slow
  // answer for an older search never replaces the newer results.
  const [submitted, setSubmitted] = useState<string | undefined>(() =>
    isEmpty(search) ? undefined : studyLogSearchPath(search),
  );
  const [pending, setPending] = useState(false);
  const { busy, action, run } = useActionBusy();
  // Settles the running search once its answer, or its failure, is in.
  const settle = useRef<() => void>(undefined);
  const query = useApiQuery<{ studyLogs: StudyLog[] }>(
    apiKey('/api/study-logs', 'search', submitted),
    submitted ?? '',
    { enabled: submitted !== undefined, staleTime: 0 },
  );
  const { refetch } = query;

  // The results shown until the next search answers. A failed search drops them: they no longer
  // match the conditions in the form, and they are not searched again later.
  const lastShown = useRef<StudyLog[] | undefined>(undefined);
  if (query.isError || submitted === undefined) lastShown.current = undefined;
  else if (query.data) lastShown.current = query.data.studyLogs;
  const logs =
    submitted === undefined || query.isError
      ? undefined
      : (query.data?.studyLogs ?? lastShown.current);
  const error = query.isFetching ? undefined : query.error?.message;

  // A new search ends its busy state once the answer, or the failure, is in.
  useEffect(() => {
    if (!pending || query.isFetching) return;
    setPending(false);
    settle.current?.();
  }, [pending, query.isFetching]);

  // Searches for `next`: the form shows it, the address keeps it and its term joins the recent ones.
  const submit = (next: Search) => {
    const path = studyLogSearchPath(next);
    setSearch(next);
    setFound(next.q.trim());
    recent.add(next.q);
    setQueryParams({
      q: next.q.trim(),
      from: next.from,
      to: next.to,
      book: next.textbookId,
    });
    void run(
      'search',
      () =>
        new Promise<void>((resolve) => {
          settle.current = resolve;
          if (path === submitted) void refetch().finally(resolve);
          else {
            setPending(true);
            setSubmitted(path);
          }
        }),
    );
  };

  const find = (event: { preventDefault(): void }) => {
    event.preventDefault();
    submit(search);
  };

  // Back to the empty form and no results.
  const clearAll = () => {
    setSearch(emptySearch());
    setSubmitted(undefined);
    setFound('');
    setQueryParams({ q: '', from: '', to: '', book: '' });
  };

  const change = (field: keyof Search) => (event: { target: { value: string } }) =>
    setSearch((current) => ({ ...current, [field]: event.target.value }));

  return (
    <section className="card" aria-label="Study log search">
      <h2 id={headingId} tabIndex={-1}>
        Study log search
      </h2>

      <form className="log-form" onSubmit={find}>
        <label className="wide">
          Search term
          <Input
            type="search"
            maxLength={50}
            disabled={busy}
            value={search.q}
            onChange={change('q')}
          />
        </label>
        <DateInput
          text="Start date"
          disabled={busy}
          max={search.to || undefined}
          value={search.from}
          onChange={change('from')}
        />
        <DateInput
          text="End date"
          disabled={busy}
          min={search.from || undefined}
          value={search.to}
          onChange={change('to')}
        />
        <label className="half">
          Textbook
          <NativeSelect disabled={busy} value={search.textbookId} onChange={change('textbookId')}>
            <option value="">All</option>
            {textbooks.map((book) => (
              <option key={book.id} value={String(book.id)}>
                {book.title}
              </option>
            ))}
          </NativeSelect>
        </label>
        <div className="actions wide">
          <BusyButton busy={action === 'search'} type="submit" disabled={busy}>
            Search
          </BusyButton>
        </div>
      </form>
      {error && (
        <p role="alert" className="error">
          Could not search: {error}
        </p>
      )}
      {!search.q.trim() && (
        <RecentSearches
          items={recent.items}
          onSelect={(term) => submit({ ...search, q: term })}
          onRemove={recent.remove}
          onClear={recent.clear}
        />
      )}
      <Notice notice={notice} />
      {logs &&
        (logs.length === 0 ? (
          <>
            <p role="status" className="sr-only">
              No results
            </p>
            <NoResults
              query={found}
              hasDates={Boolean(search.from || search.to)}
              hasFilters={Boolean(search.from || search.to || search.textbookId)}
              onWiden={() => submit({ ...search, from: '', to: '' })}
              onClear={clearAll}
            />
          </>
        ) : (
          <>
            <p role="status" className="status">
              {logs.length === 100 ? 'Showing the latest 100' : `Found ${logs.length}`}
            </p>
            <ul className="log-list search-results">
              {logs.map((log) => (
                <li key={log.id}>
                  <div className="log-head">
                    <span className="log-date">{log.studyDate}</span>
                    <span>
                      {log.startTime}–{log.endTime}
                    </span>
                    <strong>{formatMinutes(log.durationMinutes)}</strong>
                    <span className={`badge ${log.status}`}>{statusLabels[log.status]}</span>
                    {log.studyType === 'review' && <span className="badge">Review</span>}
                  </div>
                  {log.textbookTitle !== null && (
                    <p className="log-studied">
                      <SearchTermHighlight text={studiedLabel(log)} query={found} />
                    </p>
                  )}
                  {log.memo && (
                    <p className="log-memo">
                      <SearchTermHighlight text={log.memo} query={found} />
                    </p>
                  )}
                  {actions?.(log)}
                </li>
              ))}
            </ul>
          </>
        ))}
    </section>
  );
}
