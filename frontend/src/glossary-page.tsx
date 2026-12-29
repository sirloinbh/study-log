import { type InfiniteData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';

import { BusyButton } from './components/busy-button/busy-button';
import { LoadingRegion } from './components/load-state/load-state';
import { DateField } from './components/ui/date-field';
import { EmptyState } from './components/ui/empty-state';
import { Input } from './components/ui/input';
import { NativeSelect } from './components/ui/native-select';
import { Notice } from './components/ui/notice';
import { SegmentedControl } from './components/ui/segmented-control';
import { DeleteConfirm } from './delete-confirm';
import { useDiscardQuestion } from './discard-question';
import {
  bodyOf,
  emptyGlossaryForm,
  formOf,
  type GlossaryEntry,
  type GlossaryFilters,
  type GlossaryForm,
  type GlossaryKind,
  glossaryLimits,
  type GlossaryOption,
  type GlossaryPage,
  type GlossarySort,
  listPath,
  sortOptions,
} from './glossary';
import { GlossaryEntryCard } from './glossary-entry';
import { GlossaryFormCard } from './glossary-form';
import { type RequestError, requestJson } from './lib/api';
import { noticeOf } from './lib/notice-of';
import { apiKey, type ApiRequest, useApiMutation, useApiQuery } from './lib/query';
import type { Textbook } from './textbook';
import { UnsavedChangesGuard } from './ui-local/unsaved-changes';
import { useActionBusy } from './use-action-busy';

const glossaryKey = apiKey('/api/glossary');
// The search waits for this pause in the typing (#775), so a word is one request.
const searchPauseMs = 300;
type Notice = { kind: 'status' | 'alert'; text: string } | undefined;

const kinds: { value: GlossaryKind; label: string }[] = [
  { value: 'term', label: 'Terms' },
  { value: 'textbook', label: 'Textbook notes' },
];

// The glossary (#723): terms and notes from textbooks, with search, filters, sorting and links
// between entries. One tab shows one kind; the form below adds or edits an entry of that kind.
export function Glossary({ today }: { today: string }) {
  const [kind, setKind] = useState<GlossaryKind>('term');
  const [q, setQ] = useState('');
  // The search text the list is loaded with. It follows `q` after a pause.
  const [search, setSearch] = useState('');
  const [textbookId, setTextbookId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<GlossarySort>('newest');
  const [form, setForm] = useState<GlossaryForm>(() => emptyGlossaryForm(today));
  // The form as it was opened, to tell unsaved changes (#767).
  const [baseline, setBaseline] = useState(form);
  // The entry being edited. Its kind is kept with it: the tab can show the other kind.
  const [editing, setEditing] = useState<{ id: number; kind: GlossaryKind }>();
  const editingId = editing?.id;
  const formKind = editing?.kind ?? kind;
  const [deleting, setDeleting] = useState<GlossaryEntry>();
  const [notice, setNotice] = useState<Notice>();
  const [wantFocus, setWantFocus] = useState<string>();
  // A related entry to focus once the list has loaded. `searched`: its title was searched for already.
  const [wantEntry, setWantEntry] = useState<{ id: number; title: string; searched?: boolean }>();
  // Show more was pressed for this list with this many entries: the first new one gets the focus.
  const [grown, setGrown] = useState<{ path: string; count: number }>();
  const { busy, action, run } = useActionBusy();
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline);
  const { ask, question } = useDiscardQuestion(
    'glossary-title',
    'What you typed in the form is not saved yet.',
  );
  const client = useQueryClient();

  useEffect(() => {
    const timer = setTimeout(() => setSearch(q.trim()), searchPauseMs);
    return () => clearTimeout(timer);
  }, [q]);

  const filters: GlossaryFilters = { kind, q: search, textbookId, from, to, sort };
  const path = listPath(filters);
  const list = useInfiniteQuery<GlossaryPage, RequestError, InfiniteData<GlossaryPage, number>>({
    queryKey: apiKey('/api/glossary', 'list', kind, path),
    queryFn: ({ pageParam, signal }) =>
      requestJson<GlossaryPage>(listPath(filters, pageParam as number), { signal }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((sum, page) => sum + page.entries.length, 0);
      return last.entries.length > 0 && loaded < last.total ? loaded : undefined;
    },
    // The entries of the last search stay until the next answer, but not those of the other tab.
    placeholderData: (previous, query) => (query?.queryKey[2] === kind ? previous : undefined),
  });
  const { isPlaceholderData, hasNextPage } = list;
  const optionsQuery = useApiQuery<{ options: GlossaryOption[] }>(
    apiKey('/api/glossary', 'options'),
    '/api/glossary/options',
  );
  const booksQuery = useApiQuery<{ textbooks: Textbook[] }>(
    apiKey('/api/textbooks'),
    '/api/textbooks',
  );
  const write = useApiMutation<unknown, ApiRequest>((request) => request);
  // An entry added since the first page loaded moves the others down, so one can come twice.
  const entries = useMemo(
    () =>
      list.data && [
        ...new Map(
          list.data.pages.flatMap((page) => page.entries).map((entry) => [entry.id, entry]),
        ).values(),
      ],
    [list.data],
  );
  const total = list.data?.pages.at(-1)?.total ?? 0;
  const books = booksQuery.data?.textbooks ?? [];
  // An entry cannot relate to itself.
  const options = (optionsQuery.data?.options ?? []).filter((option) => option.id !== editingId);

  useEffect(() => {
    if (!wantFocus || busy) return;
    setWantFocus(undefined);
    document.getElementById(wantFocus)?.focus?.();
  }, [wantFocus, busy]);

  const reload = () => {
    void client.invalidateQueries({ queryKey: glossaryKey });
  };
  const reset = () => {
    const empty = emptyGlossaryForm(today);
    setForm(empty);
    setBaseline(empty);
    setEditing(undefined);
  };
  const changeKind = (next: GlossaryKind) => {
    setKind(next);
    setNotice(undefined);
    reset();
  };

  const fail = (error: RequestError, id?: number) => {
    setNotice({ kind: 'alert', text: error.message });
    if (error.status === 404 && id !== undefined && id === editingId) reset();
    reload();
  };

  const save = () =>
    run('save', async () => {
      const id = editingId;
      try {
        await write.mutateAsync({
          path: id === undefined ? '/api/glossary' : `/api/glossary/${id}`,
          method: id === undefined ? 'POST' : 'PUT',
          body: bodyOf(formKind, form),
        });
        setNotice({ kind: 'status', text: id === undefined ? 'Added' : 'Updated' });
        reset();
        reload();
      } catch (error) {
        fail(error as RequestError, id);
      }
    });

  const remove = (entry: GlossaryEntry) =>
    run('delete', async () => {
      try {
        await write.mutateAsync({ path: `/api/glossary/${entry.id}`, method: 'DELETE' });
        setNotice({ kind: 'status', text: 'Deleted' });
        if (editingId === entry.id) reset();
        reload();
        setWantFocus('glossary-list');
      } catch (error) {
        fail(error as RequestError, entry.id);
        setWantFocus('glossary-list');
      } finally {
        setDeleting(undefined);
      }
    });

  const edit = (entry: GlossaryEntry) => {
    const opened = formOf(entry);
    setEditing({ id: entry.id, kind: entry.kind });
    setNotice(undefined);
    setForm(opened);
    setBaseline(opened);
    document.getElementById('glossary-title')?.focus?.();
  };

  // A related entry of the other kind is on the other tab: switch to it, clear the filters that
  // could hide it, then focus it once it is on the page. The form follows the tab, as in `changeKind`.
  const openRelated = (option: GlossaryOption) => {
    if (option.kind !== kind) changeKind(option.kind);
    setQ('');
    setSearch('');
    setTextbookId('');
    setFrom('');
    setTo('');
    setWantEntry({ id: option.id, title: option.title });
  };
  useEffect(() => {
    if (!wantEntry || !entries || isPlaceholderData) return;
    const element = document.getElementById(`glossary-${wantEntry.id}`);
    if (!element && hasNextPage && !wantEntry.searched) {
      // It is on a later page: search for its title instead of loading every page before it.
      const title = wantEntry.title.slice(0, glossaryLimits.query).trim();
      setQ(title);
      setSearch(title);
      setWantEntry({ ...wantEntry, searched: true });
      return;
    }
    // Tried once: an entry the loaded list leaves out must not take focus at some later time.
    setWantEntry(undefined);
    if (!element) return;
    element.scrollIntoView?.({ block: 'center' });
    element.focus();
  }, [wantEntry, entries, isPlaceholderData, hasNextPage]);

  // Show more can go away with the last page, so the focus moves on to the first new entry.
  useEffect(() => {
    if (!grown) return;
    if (grown.path !== path) return setGrown(undefined);
    const first = entries?.[grown.count];
    if (!first) return;
    setGrown(undefined);
    document.getElementById(`glossary-${first.id}`)?.focus();
  }, [grown, path, entries]);

  const filtered = search !== '' || textbookId !== '' || from !== '' || to !== '';
  const loadError = list.error?.message;

  return (
    <div className="glossary">
      <SegmentedControl
        label="Glossary tab"
        options={kinds}
        value={kind}
        onValueChange={(next) => next !== kind && ask(dirty, () => changeKind(next))}
      />
      <GlossaryFormCard
        key={`${formKind}-${editingId ?? 'new'}`}
        kind={formKind}
        form={form}
        editing={editingId !== undefined}
        textbooks={books}
        options={options}
        busy={busy}
        saving={action === 'save'}
        today={today}
        onChange={(change) => {
          setNotice(undefined);
          setForm((current) => ({ ...current, ...change }));
        }}
        onSubmit={() => void save()}
        onCancel={() => ask(dirty, reset, 'glossary-title')}
      />
      <UnsavedChangesGuard dirty={dirty} />
      {question}
      <Notice notice={noticeOf(notice)} />
      <section className="card">
        <h2 id="glossary-list" tabIndex={-1}>
          {kind === 'term' ? 'Terms' : 'Textbook notes'}
        </h2>
        <div className="log-form glossary-filters">
          <label>
            Search
            <Input
              type="search"
              maxLength={glossaryLimits.query}
              value={q}
              onChange={(event) => setQ(event.target.value)}
            />
          </label>
          {kind === 'textbook' && (
            <label>
              Textbook
              <NativeSelect
                value={textbookId}
                onChange={(event) => setTextbookId(event.target.value)}
              >
                <option value="">All textbooks</option>
                {books.map((book) => (
                  <option key={book.id} value={book.id}>
                    {book.title}
                  </option>
                ))}
              </NativeSelect>
            </label>
          )}
          <div>
            <span className="status" aria-hidden>
              From
            </span>
            <DateField
              label="From"
              today={today}
              value={from}
              onValueChange={setFrom}
              max={to || undefined}
            />
          </div>
          <div>
            <span className="status" aria-hidden>
              To
            </span>
            <DateField
              label="To"
              today={today}
              value={to}
              onValueChange={setTo}
              min={from || undefined}
            />
          </div>
          <label>
            Sort
            <NativeSelect
              value={sort}
              onChange={(event) => setSort(event.target.value as GlossarySort)}
            >
              {sortOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </NativeSelect>
          </label>
        </div>
        {loadError && (
          <p role="alert" className="error">
            Could not load the glossary: {loadError}
          </p>
        )}
        {/* Always on the page, so a screen reader hears each new count. */}
        <p className="status" aria-live="polite">
          {entries &&
            (total > entries.length
              ? `Showing ${entries.length} of ${total}`
              : `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`)}
        </p>
        {entries === undefined ? (
          !loadError && <LoadingRegion label="Loading the glossary" />
        ) : entries.length === 0 ? (
          <EmptyState
            title={
              filtered
                ? 'No entries match'
                : kind === 'term'
                  ? 'No terms yet'
                  : 'No textbook notes yet'
            }
            headingLevel="h3"
          />
        ) : (
          <>
            <div className="glossary-entries" aria-busy={isPlaceholderData}>
              {entries.map((entry) => (
                <GlossaryEntryCard
                  key={entry.id}
                  entry={entry}
                  busy={busy}
                  onEdit={() => ask(dirty, () => edit(entry), 'glossary-title')}
                  onDelete={() => setDeleting(entry)}
                  onOpenRelated={(id) => {
                    const option = entry.related.find((item) => item.id === id);
                    if (option)
                      ask(
                        dirty && option.kind !== kind,
                        () => openRelated(option),
                        `glossary-${option.id}`,
                      );
                  }}
                />
              ))}
            </div>
            {hasNextPage && !isPlaceholderData && (
              <BusyButton
                type="button"
                variant="outline"
                busy={list.isFetchingNextPage}
                onClick={() => {
                  setGrown({ path, count: entries.length });
                  void list.fetchNextPage();
                }}
              >
                Show more
              </BusyButton>
            )}
          </>
        )}
        <DeleteConfirm
          open={deleting !== undefined}
          title="Delete this entry?"
          description={deleting?.title}
          onConfirm={() => (deleting ? remove(deleting) : undefined)}
          onCancel={() => setDeleting(undefined)}
        />
      </section>
    </div>
  );
}
