import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';

import {
  type Result,
  resultLabels,
  siteLabels,
  statusMarks,
  type TableRow,
  tierGroupOf,
  tierGroups,
  tierLabel,
  type TopicNote,
} from './coding';
import { CodingProblemCode } from './coding-problem-code';
import { type Change, CodingProblemDetail } from './coding-problem-detail';
import { CodingProblemMemo } from './coding-problem-memo';
import { CodingStageProgress } from './coding-stage-progress';
import { NoFilterResults } from './components/empty-states/empty-states';
import { LoadingRegion } from './components/load-state/load-state';
import { ToggleChips } from './components/toggle-chips/toggle-chips';
import { Button } from './components/ui/button';
import { ConfirmDialog } from './components/ui/confirm-dialog';
import { EmptyState } from './components/ui/empty-state';
import { Input } from './components/ui/input';
import { NativeSelect } from './components/ui/native-select';
import { Notice } from './components/ui/notice';
import { apiKey, useApiQuery } from './lib/query';
import type { NoticeValue } from './lib/use-notice';
import { cn } from './lib/utils';
import { useReveal } from './search-target';
import { SortableHead } from './ui-local/data-table';
import { formatSort, parseSort, sortRows } from './ui-local/data-table-sort';
import { DetailDrawer } from './ui-local/drawer';
import { setQueryParams, useQueryParam } from './ui-local/search-filters';
import { type UnsavedField, useReportDirty } from './use-report-dirty';

const rowKey = (row: Pick<TableRow, 'site' | 'problemKey'>) => `${row.site}:${row.problemKey}`;
const unique = (values: string[]) => [...new Set(values.filter(Boolean))];

// A named row of filter chips, each with the number of rows it would show. Clicking the chosen chip clears the filter.
function ChipRow({
  label,
  value,
  options,
  onChange,
  children,
}: {
  label: string;
  value: string;
  options: { value: string; label: string; count: number }[];
  onChange: (value: string) => void;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="coding-chip-group">
      <span id={id} className="text-body-sm font-medium">
        {label}
      </span>
      <ToggleChips
        aria-labelledby={id}
        value={value}
        onValueChange={onChange}
        options={options.map((option) => ({
          value: option.value,
          label: (
            <>
              {option.label}&nbsp;<span className="tabular-nums opacity-70">{option.count}</span>
            </>
          ),
        }))}
      />
      {children}
    </div>
  );
}

// The sortable columns; the sort, the filters and the search live in the address (#592).
// How many tag chips show before "Show all tags" (#645).
const tagsShown = 6;
const sortFields = ['no', 'title', 'tier', 'status', 'solved', 'attempts'] as const;
const sortLabels: Record<(typeof sortFields)[number], string> = {
  no: 'No.',
  title: 'Title',
  tier: 'Tier',
  status: 'Status',
  solved: 'Solved on',
  attempts: 'Attempts',
};
const statusRank = (row: TableRow) =>
  row.status === null ? null : statusMarks.findIndex((entry) => entry.result === row.status);
const sortKey = (row: TableRow, field: string): string | number | null => {
  switch (field) {
    case 'no':
      return row.problemKey;
    case 'title':
      return row.title;
    case 'tier':
      return row.level;
    case 'status':
      return statusRank(row);
    case 'solved':
      return row.solvedOn;
    default:
      return row.attemptCount;
  }
};

type Filters = { stage: string; topic: string; status: string; tier: string; query: string };
// A row passes when it matches every filter except `skip`, so a chip can count what it would show.
const passes = (row: TableRow, f: Filters, skip?: keyof Filters) =>
  (skip === 'stage' || !f.stage || row.stage === f.stage) &&
  (skip === 'topic' || !f.topic || row.topic === f.topic) &&
  (skip === 'status' ||
    !f.status ||
    (f.status === 'none' ? row.status === null : row.status === f.status)) &&
  (skip === 'tier' || !f.tier || tierGroupOf(row.level) === f.tier) &&
  (!f.query ||
    row.problemKey.toLowerCase().includes(f.query) ||
    row.title.toLowerCase().includes(f.query));

// The problems as tables grouped by difficulty (#555): one table per tier group in curriculum
// order, the status set from the row (O, △, X), and the link to the problem. Opening a row shows
// its attempts.
export function CodingProblemTable({
  today,
  busy,
  action,
  change,
  notice,
  onDrawer,
  onDirty,
  searchKey,
}: {
  today: string;
  /** The navigation that brought the search in the address, when it was a search result (#786). */
  searchKey?: string | undefined;
  busy: boolean;
  action: string | undefined;
  /** `from` is the problem whose drawer the change is made in. */
  change: (...args: [...Parameters<Change>, from?: string]) => Promise<boolean>;
  /** The message of the last change made in the open drawer. */
  notice: NoticeValue | undefined;
  /** Told which problem's drawer is on the page. */
  onDrawer: (key: string | undefined) => void;
  /** Told whether the open drawer holds text that is not saved. */
  onDirty: (dirty: boolean) => void;
}) {
  const table = useApiQuery<{ problems: TableRow[]; notes?: TopicNote[] }>(
    apiKey('/api/coding', 'table'),
    '/api/coding/table',
    { staleTime: 0 },
  );
  const [stage, setStage] = useQueryParam('stage');
  const [topic, setTopic] = useQueryParam('topic');
  const [status, setStatus] = useQueryParam('status');
  const [tier, setTier] = useQueryParam('tier');
  const [search, setSearch] = useQueryParam('q');
  const [sortValue, setSortValue] = useQueryParam('sort');
  const [open, setOpen] = useState<string>();
  const [allTags, setAllTags] = useState(false);
  const sort = parseSort(sortValue, sortFields);

  const all = table.data?.problems;
  useReveal(all && searchKey ? 'coding-results' : undefined, searchKey);
  const stages = useMemo(() => unique((all ?? []).map((row) => row.stage)), [all]);
  const topics = useMemo(() => unique((all ?? []).map((row) => row.topic)), [all]);
  const filters: Filters = { stage, topic, status, tier, query: search.trim().toLowerCase() };
  const shown = useMemo(
    () => (all ?? []).filter((row) => passes(row, filters)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `filters` is rebuilt from these values each render
    [all, stage, topic, status, tier, search],
  );
  const groups = tierGroups
    .map((group) => ({
      group,
      rows: sortRows(
        shown.filter((row) => tierGroupOf(row.level) === group),
        sort,
        sortKey,
      ),
    }))
    .filter(({ rows }) => rows.length > 0);
  const countWith = (skip: keyof Filters, test: (row: TableRow) => boolean) =>
    (all ?? []).filter((row) => passes(row, filters, skip) && test(row)).length;
  const clearFilters = () => setQueryParams({ stage: '', topic: '', status: '', tier: '', q: '' });
  const openRow = open === undefined ? undefined : (all ?? []).find((row) => rowKey(row) === open);

  // On a phone the sheet covers the page, so its messages are shown inside it (#766).
  const drawerKey = openRow && open;
  useEffect(() => onDrawer(drawerKey), [drawerKey, onDrawer]);
  const changeInDrawer: Change = (name, request, done) => change(name, request, done, open);

  // Text typed in the drawer that is not saved. Closing the drawer or opening another problem asks first.
  const [dirtyMemo, setDirtyMemo] = useState(false);
  const [dirtyCode, setDirtyCode] = useState(false);
  const [unsavedAttempt, setUnsavedAttempt] = useState<UnsavedField>(false);
  const dirty = dirtyMemo || dirtyCode || unsavedAttempt !== false;
  useReportDirty(dirty, onDirty);
  const [leaving, setLeaving] = useState<{ to: string | undefined }>();
  const drawerBody = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const show = (to: string | undefined) => {
    if (!dirty) return setOpen(to);
    // Keep editing goes back to the text. Focus outside the drawer would ask to close it again.
    const focused = document.activeElement;
    returnFocus.current =
      focused instanceof HTMLElement && drawerBody.current?.contains(focused)
        ? focused
        : dirtyMemo || dirtyCode || unsavedAttempt === false
          ? (drawerBody.current?.querySelector('textarea') ?? null)
          : document.getElementById(unsavedAttempt);
    setLeaving({ to });
  };

  // Saves an attempt dated today. A problem that is not in the log yet is added with it.
  const mark = (row: TableRow, result: Result) =>
    change(
      `mark-${rowKey(row)}`,
      row.problemId === null
        ? {
            path: '/api/coding/problems',
            method: 'POST',
            body: {
              site: row.site,
              problemKey: row.problemKey,
              title: row.title,
              ...(row.level === null ? {} : { level: row.level }),
              attempt: { date: today, result },
            },
          }
        : {
            path: `/api/coding/problems/${row.problemId}/attempts`,
            method: 'POST',
            body: { date: today, result },
          },
      `${row.title}: ${resultLabels[result]}`,
    );

  return (
    <section className="card" id="coding-problems" aria-label="Problems">
      <h2>Problems</h2>
      {all && <CodingStageProgress rows={all} notes={table.data?.notes ?? []} />}
      <div className="log-form coding-filters">
        <label>
          Stage
          <NativeSelect value={stage} onChange={(event) => setStage(event.target.value)}>
            <option value="">All stages</option>
            {stages.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="coding-sort-select">
          Sort by
          <NativeSelect value={sortValue} onChange={(event) => setSortValue(event.target.value)}>
            <option value="">Curriculum order</option>
            {sortFields.flatMap((field) => [
              <option key={field} value={field}>
                {sortLabels[field]}, ascending
              </option>,
              <option key={`-${field}`} value={`-${field}`}>
                {sortLabels[field]}, descending
              </option>,
            ])}
          </NativeSelect>
        </label>
        <label>
          Search
          <Input
            maxLength={50}
            placeholder="Number or title"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>
      {all && all.length > 0 && (
        <div className="coding-chips">
          <ChipRow
            label="Status"
            value={status}
            onChange={setStatus}
            options={[
              ...statusMarks.map(({ mark, result, label }) => ({
                value: result,
                label: `${mark} ${label}`,
                count: countWith('status', (row) => row.status === result),
              })),
              {
                value: 'none',
                label: 'Not tried',
                count: countWith('status', (row) => row.status === null),
              },
            ]}
          />
          <ChipRow
            label="Tier"
            value={tier}
            onChange={setTier}
            options={tierGroups.map((group) => ({
              value: group,
              label: group,
              count: countWith('tier', (row) => tierGroupOf(row.level) === group),
            }))}
          />
          <ChipRow
            label="Tag"
            value={topic}
            onChange={setTopic}
            options={(allTags
              ? topics
              : topics.filter((value, index) => index < tagsShown || value === topic)
            ).map((value) => ({
              value,
              label: value,
              count: countWith('topic', (row) => row.topic === value),
            }))}
          >
            {topics.length > tagsShown && (
              <Button
                type="button"
                variant="ghost"
                aria-expanded={allTags}
                onClick={() => setAllTags(!allTags)}
              >
                {allTags ? 'Show fewer tags' : `Show all ${topics.length} tags`}
              </Button>
            )}
          </ChipRow>
          <p aria-live="polite" className="status">
            {shown.length === all.length
              ? `${all.length} problems`
              : `${shown.length} of ${all.length} problems`}
          </p>
        </div>
      )}
      {table.error ? (
        <p role="alert" className="error">
          Could not load the problems: {table.error.message}
        </p>
      ) : all === undefined ? (
        <LoadingRegion label="Loading the problems" />
      ) : all.length === 0 ? (
        <EmptyState title="No problems yet" headingLevel="h3" />
      ) : groups.length === 0 ? (
        <NoFilterResults
          subject="problems"
          headingLevel="h3"
          resetLabel="Clear filters"
          onReset={clearFilters}
        />
      ) : (
        groups.map(({ group, rows }, index) => (
          <div
            key={group}
            id={index === 0 ? 'coding-results' : undefined}
            tabIndex={-1}
            className="coding-tier"
          >
            <h3>
              {group} <span className="status">({rows.length})</span>
            </h3>
            <table className="coding-table" aria-label={`${group} problems`}>
              <thead>
                <tr>
                  {(
                    [
                      ['no', 'No.'],
                      ['title', 'Title'],
                      ['tier', 'Tier'],
                      ['status', 'Status'],
                      ['solved', 'Solved on'],
                    ] as const
                  ).map(([field, label]) => (
                    <SortableHead
                      key={field}
                      field={field}
                      label={label}
                      sort={sort}
                      onSort={(next) => setSortValue(formatSort(next))}
                    />
                  ))}
                  <th scope="col">Link</th>
                  <SortableHead
                    field="attempts"
                    label="Attempts"
                    sort={sort}
                    onSort={(next) => setSortValue(formatSort(next))}
                  />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const key = rowKey(row);
                  return (
                    <ProblemTableRow
                      key={key}
                      row={row}
                      busy={busy}
                      expanded={open === key}
                      onToggle={() => show(open === key ? undefined : key)}
                      onMark={(result) => void mark(row, result)}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
        ))
      )}
      {openRow && (
        <DetailDrawer
          open
          onOpenChange={(next) => !next && show(undefined)}
          title={openRow.title}
          description={`${siteLabels[openRow.site]} ${openRow.problemKey}`}
        >
          {/* Stays in view while the sheet scrolls: the Save button can be far below the top. */}
          <Notice
            notice={notice}
            className={cn('sticky top-0 z-10 bg-background', notice && 'py-2')}
          />
          {/* Keyed by the problem, so one problem's draft is never shown on another. */}
          <div key={open} ref={drawerBody}>
            <CodingProblemMemo
              row={openRow}
              busy={busy}
              action={action}
              change={changeInDrawer}
              onDirty={setDirtyMemo}
            />
            {openRow.problemId === null ? (
              <p className="status">No attempts yet. Set a status to start the log.</p>
            ) : (
              <>
                <CodingProblemCode
                  problem={{ id: openRow.problemId, title: openRow.title }}
                  busy={busy}
                  action={action}
                  change={changeInDrawer}
                  onDirty={setDirtyCode}
                />
                <CodingProblemDetail
                  problem={{ id: openRow.problemId, title: openRow.title }}
                  today={today}
                  busy={busy}
                  action={action}
                  change={changeInDrawer}
                  onDirty={setUnsavedAttempt}
                />
                <ConfirmDialog
                  title="Delete this problem?"
                  description="Its attempts are deleted too. Study logs made from them stay."
                  onConfirm={async () => {
                    const deleted = await changeInDrawer(
                      'delete-problem',
                      { path: `/api/coding/problems/${openRow.problemId}`, method: 'DELETE' },
                      'Problem deleted',
                    );
                    if (deleted) setOpen(undefined);
                  }}
                  trigger={
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      aria-label={`${openRow.title} delete`}
                    >
                      Delete problem
                    </Button>
                  }
                />
              </>
            )}
          </div>
          {/* Inside the drawer: a dialog outside it would count as a click outside and ask to close it. */}
          <ConfirmDialog
            open={leaving !== undefined}
            onOpenChange={(next) => !next && setLeaving(undefined)}
            title="Discard your changes?"
            description={`What you typed for ${openRow.title} is not saved yet.`}
            confirmLabel="Discard"
            cancelLabel="Keep editing"
            returnFocusRef={returnFocus}
            onConfirm={() => setOpen(leaving?.to)}
          />
        </DetailDrawer>
      )}
    </section>
  );
}

function ProblemTableRow({
  row,
  busy,
  expanded,
  onToggle,
  onMark,
}: {
  row: TableRow;
  busy: boolean;
  expanded: boolean;
  onToggle: () => void;
  onMark: (result: Result) => void;
}) {
  const name = `${siteLabels[row.site]} ${row.problemKey} ${row.title}`;
  return (
    <>
      <tr>
        <td className="coding-no">{row.problemKey}</td>
        <th scope="row" className="coding-title">
          {row.title}
          {row.whenToSolve && (
            <span className="coding-when status">Solve it after: {row.whenToSolve}</span>
          )}
        </th>
        <td className="coding-tier-cell">{tierLabel(row.level) ?? 'Unrated'}</td>
        <td className="coding-status">
          <div role="group" aria-label={`Status of ${name}`} className="coding-marks">
            {statusMarks.map(({ mark, result, label }) => (
              <Button
                key={result}
                type="button"
                variant={row.status === result ? 'default' : 'outline'}
                aria-pressed={row.status === result}
                aria-label={`${label}: ${row.title}`}
                disabled={busy}
                onClick={() => row.status !== result && onMark(result)}
              >
                {mark}
              </Button>
            ))}
          </div>
        </td>
        <td className="coding-solved-on">{row.solvedOn ?? ''}</td>
        <td className="coding-link">
          {row.url && (
            <a href={row.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${name}`}>
              Open
            </a>
          )}
        </td>
        <td className="coding-attempts">
          <Button
            type="button"
            variant="outline"
            aria-expanded={expanded}
            aria-haspopup="dialog"
            aria-label={`${row.title} attempts`}
            onClick={onToggle}
          >
            {row.attemptCount}
          </Button>
          {row.hasCode && <span className="coding-has-code">Code</span>}
        </td>
      </tr>
    </>
  );
}
