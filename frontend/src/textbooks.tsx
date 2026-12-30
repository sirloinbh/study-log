import { useQueryClient } from '@tanstack/react-query';
import React, { useEffect, useState } from 'react';

import { claudeTimeoutMs } from './claude-timeout';
import { BusyButton } from './components/busy-button/busy-button';
import { LoadingRegion } from './components/load-state/load-state';
import { Button } from './components/ui/button';
import { Combobox } from './components/ui/combobox';
import { ConfirmDialog } from './components/ui/confirm-dialog';
import { EmptyState } from './components/ui/empty-state';
import { Input } from './components/ui/input';
import { Notice } from './components/ui/notice';
import { DeleteConfirm } from './delete-confirm';
import { useDiscardQuestion } from './discard-question';
import { Exercises } from './exercises';
import { ImportantExercises } from './important-exercises';
import { type RequestError, requestJson } from './lib/api';
import { noticeOf } from './lib/notice-of';
import { apiKey, type ApiRequest, useApiMutation, useApiQuery } from './lib/query';
import { idParam, useArrival, useReveal, useSearchTarget } from './search-target';
import {
  type ContentNode,
  emptyTextbookForm,
  limits,
  type Textbook,
  type TextbookForm,
  textbookMeta,
} from './textbook';
import { TextbookContents } from './textbook-contents';
import { UnsavedChangesGuard } from './ui-local/unsaved-changes';
import { useActionBusy } from './use-action-busy';
import type { UnsavedField } from './use-report-dirty';

const textbooksKey = apiKey('/api/textbooks');

type Notice = { kind: 'status' | 'alert'; text: string } | undefined;

// Same breakpoint as style.css, where the list and detail stack.
const singleColumn = '(max-width: 760px)';

// The textbook, section or exercise the address names (a search result, #786).
type Target = {
  key: string;
  bookId: number;
  sectionId?: number | undefined;
  exerciseId?: number | undefined;
};

export function TextbooksPage() {
  const { params, key } = useSearchTarget();
  const bookId = idParam(params, 'book');
  return (
    <Textbooks
      target={
        bookId === undefined
          ? undefined
          : {
              key,
              bookId,
              sectionId: idParam(params, 'section'),
              exerciseId: idParam(params, 'exercise'),
            }
      }
    />
  );
}

export function Textbooks({ target }: { target?: Target | undefined }) {
  const [form, setForm] = useState<TextbookForm>(emptyTextbookForm);
  const [editingId, setEditingId] = useState<number | undefined>(undefined);
  // The unsaved new textbook, restored after an edit is saved or cancelled.
  const [draft, setDraft] = useState<TextbookForm | undefined>(undefined);
  const [notice, setNotice] = useState<Notice>(undefined);
  // The textbook an edit started from, to tell unsaved changes (#675), and the Cancel confirmation.
  const [baseline, setBaseline] = useState<TextbookForm>();
  const [discarding, setDiscarding] = useState(false);
  // The field of the exercises card with unsaved text; showing another textbook would drop it (#767).
  const [exerciseUnsaved, setExerciseUnsaved] = useState<UnsavedField>(false);
  const { ask, question } = useDiscardQuestion(
    'exercise-body',
    'What you typed in the exercises is not saved yet.',
  );
  // The store link the person pasted to fill the form (#482).
  const [link, setLink] = useState('');
  // One request at a time: fields and action buttons are disabled while a save or delete is pending.
  const { busy, action, run } = useActionBusy();
  const [selectedId, setSelectedId] = useState<number | undefined>(undefined);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // The element to focus once the delete flow has re-rendered and the buttons are enabled again:
  // the confirm button, the delete button after a cancel, or the list heading once the entry is
  // gone (#65). Without it focus falls to the page when the focused button is swapped out.
  const [wantFocus, setWantFocus] = useState<string>();
  useEffect(() => {
    if (!wantFocus || busy) return;
    setWantFocus(undefined);
    document.getElementById(wantFocus)?.focus?.();
  }, [wantFocus, busy]);
  // The contents tree the contents card shows, shared with the exercises card.
  const [contents, setContents] = useState<{
    textbookId: number;
    tree?: ContentNode[] | undefined;
    failed: boolean;
  }>();

  // The list is read again after a change (and after a failed one, which may mean it is out of date).
  // A failed read keeps the list on screen and only reports that it could not be refreshed.
  const client = useQueryClient();
  const listQuery = useApiQuery<{ textbooks: Textbook[] }>(textbooksKey, '/api/textbooks');
  const books = listQuery.data?.textbooks;
  // Authors and editions already used are offered as suggestions; a new value can still be typed.
  const used = (field: 'author' | 'edition') => [
    ...new Set((books ?? []).map((book) => book[field].trim()).filter(Boolean)),
  ];
  const loadError = listQuery.error?.message;
  const write = useApiMutation<unknown, ApiRequest>((request) => request);
  const reload = () => void client.invalidateQueries({ queryKey: textbooksKey });

  // The detail follows the list, so a textbook deleted elsewhere disappears on the next reload.
  const selected = books?.find((book) => book.id === selectedId);

  // What a search result asked to see, until another textbook is picked. Showing it asks first when that would drop text
  // typed in the exercises, like picking a textbook does.
  const [found, setFound] = useState<Target>();
  useArrival(target, (next) => {
    const drops = next.bookId !== selectedId || next.sectionId !== undefined;
    ask(drops && exerciseUnsaved, () => {
      setSelectedId(next.bookId);
      setConfirmingDelete(false);
      setFound(next);
    });
  });
  const shownTarget = found && found.bookId === selected?.id ? found : undefined;
  const section =
    shownTarget?.sectionId === undefined
      ? undefined
      : {
          key: shownTarget.key,
          sectionId: shownTarget.sectionId,
          exerciseId: shownTarget.exerciseId,
        };
  useReveal(shownTarget && !section ? 'textbook-detail' : undefined, shownTarget?.key);

  const change = (field: keyof TextbookForm) => (event: { target: { value: string } }) => {
    setNotice(undefined);
    setForm((current) => ({ ...current, [field]: event.target.value }));
  };

  // A new entry is unsaved once any field has text; an edit, once it differs from the textbook.
  const dirty =
    editingId === undefined
      ? form.title !== '' || form.author !== '' || form.edition !== ''
      : baseline !== undefined &&
        (form.title !== baseline.title ||
          form.author !== baseline.author ||
          form.edition !== baseline.edition);

  const leaveEdit = () => {
    setForm(draft ?? emptyTextbookForm());
    setDraft(undefined);
    setEditingId(undefined);
  };

  // `id` is the textbook the failed request targeted.
  const fail = (error: RequestError, id?: number) => {
    setNotice({ kind: 'alert', text: error.message });
    // Only a 404 on the textbook being edited ends the edit, so unsaved changes survive otherwise.
    if (error.status === 404 && id !== undefined && id === editingId) leaveEdit();
    reload();
  };

  const save = async (event: { preventDefault(): void }) => {
    event.preventDefault();
    await run('save', async () => {
      try {
        const data = (await write.mutateAsync({
          path: editingId === undefined ? '/api/textbooks' : `/api/textbooks/${editingId}`,
          method: editingId === undefined ? 'POST' : 'PUT',
          body: form,
        })) as { textbook: Textbook };
        setNotice({
          kind: 'status',
          text: editingId === undefined ? 'Registered' : 'Updated',
        });
        if (editingId === undefined) setForm(emptyTextbookForm());
        else leaveEdit();
        // The saved textbook is shown, unless that would drop a problem being typed under another one.
        if (!exerciseUnsaved) setSelectedId(data.textbook.id);
        setConfirmingDelete(false);
        reload();
      } catch (error) {
        fail(error as RequestError, editingId);
      }
    });
  };

  // Asks the server to read a Yes24 or Kyobo link with Claude. Nothing is saved: the answer fills
  // the form, and the person fixes it and presses Register.
  const fillFromLink = async () => {
    if (!link.trim()) return;
    await run('link', async () => {
      setNotice(undefined);
      try {
        const data = await requestJson<{ textbook: TextbookForm }>('/api/textbooks/from-link', {
          method: 'POST',
          body: { url: link.trim() },
          timeoutMs: claudeTimeoutMs,
        });
        setForm({
          title: data.textbook.title,
          author: data.textbook.author,
          edition: data.textbook.edition,
        });
        setLink('');
        setNotice({ kind: 'status', text: 'Filled in from the link. Check it, then register' });
      } catch (error) {
        setNotice({ kind: 'alert', text: (error as RequestError).message });
      }
    });
  };

  const select = (id: number) => {
    setFound(undefined);
    setSelectedId(id);
    setConfirmingDelete(false);
    // On a phone the detail sits below the list; bring it into view. Side by side on a wider
    // screen it is already visible, so keyboard focus stays in the list.
    if (globalThis.matchMedia?.(singleColumn).matches)
      document.getElementById('textbook-detail')?.focus?.();
  };

  const edit = (book: Textbook) => {
    if (editingId === undefined) setDraft(form);
    setEditingId(book.id);
    setConfirmingDelete(false);
    setNotice(undefined);
    const loaded = { title: book.title, author: book.author, edition: book.edition };
    setBaseline(loaded);
    setForm(loaded);
    document.getElementById('textbook-title')?.focus?.();
  };

  const remove = async (id: number) => {
    await run('delete', async () => {
      try {
        await write.mutateAsync({ path: `/api/textbooks/${id}`, method: 'DELETE' });
        setNotice({ kind: 'status', text: 'Deleted' });
        if (editingId === id) leaveEdit();
        setSelectedId(undefined);
        reload();
        setWantFocus('textbook-list');
      } catch (error) {
        fail(error as RequestError, id);
        // Already gone elsewhere: like a delete. Otherwise the detail stays with its delete button.
        setWantFocus((error as RequestError).status === 404 ? 'textbook-list' : 'textbook-delete');
      } finally {
        setConfirmingDelete(false);
      }
    });
  };

  return (
    <div className="textbooks">
      <section className="card">
        <h2>{editingId === undefined ? 'Register a textbook' : 'Edit the textbook'}</h2>
        <form className="log-form textbook-form" onSubmit={(event) => void save(event)}>
          {editingId === undefined && (
            <div className="wide">
              <label htmlFor="textbook-link">Fill in from a Yes24 or Kyobo Book Centre link</label>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  id="textbook-link"
                  type="url"
                  inputMode="url"
                  maxLength={2000}
                  disabled={busy}
                  value={link}
                  onChange={(event) => {
                    setNotice(undefined);
                    setLink(event.target.value);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return;
                    event.preventDefault();
                    void fillFromLink();
                  }}
                />
                <BusyButton
                  busy={action === 'link'}
                  type="button"
                  variant="outline"
                  disabled={busy || !link.trim()}
                  onClick={() => void fillFromLink()}
                >
                  Fill in
                </BusyButton>
              </div>
            </div>
          )}
          <label className="title">
            Title
            <Input
              id="textbook-title"
              required
              maxLength={limits.title}
              disabled={busy}
              value={form.title}
              onChange={change('title')}
            />
          </label>
          <div className="combo-field">
            <label htmlFor="textbook-author">Author</label>
            <Combobox
              id="textbook-author"
              maxLength={limits.author}
              disabled={busy}
              value={form.author}
              onValueChange={(value) => change('author')({ target: { value } })}
              options={used('author')}
              listLabel="Authors already used"
            />
          </div>
          <div className="combo-field">
            <label htmlFor="textbook-edition">Edition</label>
            <Combobox
              id="textbook-edition"
              maxLength={limits.edition}
              disabled={busy}
              value={form.edition}
              onValueChange={(value) => change('edition')({ target: { value } })}
              options={used('edition')}
              listLabel="Editions already used"
            />
          </div>
          <div className="actions wide">
            <BusyButton busy={action === 'save'} type="submit" disabled={busy}>
              {editingId === undefined ? 'Register' : 'Save changes'}
            </BusyButton>
            {editingId !== undefined && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => (dirty ? setDiscarding(true) : leaveEdit())}
              >
                Cancel
              </Button>
            )}
          </div>
          <UnsavedChangesGuard dirty={dirty || exerciseUnsaved !== false} />
        </form>
        <ConfirmDialog
          open={discarding}
          onOpenChange={setDiscarding}
          title="Discard your changes?"
          description="The changes to this textbook are not saved yet."
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          onConfirm={() => leaveEdit()}
        />
        {question}
        <Notice notice={noticeOf(notice)} />
      </section>
      <div className="textbook-browser">
        <section className="card">
          <h2 id="textbook-list" tabIndex={-1}>
            Textbook list
          </h2>
          {loadError && (
            <p role="alert" className="error">
              Could not load the textbooks: {loadError}
            </p>
          )}
          {books === undefined ? (
            !loadError && <LoadingRegion label="Loading the textbooks" />
          ) : books.length === 0 ? (
            <EmptyState
              title="No textbooks registered yet"
              description="Add your first textbook with the form above, then log what you study from it."
              headingLevel="h3"
            />
          ) : (
            <ul className="log-list">
              {books.map((book) => (
                <li key={book.id} className={book.id === selectedId ? 'editing' : ''}>
                  <button
                    type="button"
                    className="book-title"
                    aria-current={book.id === selectedId ? 'true' : undefined}
                    onClick={() =>
                      ask(
                        book.id !== selectedId && exerciseUnsaved,
                        () => select(book.id),
                        // Where `select` puts focus on a phone; elsewhere it stays in the list.
                        globalThis.matchMedia?.(singleColumn).matches ? 'textbook-detail' : '',
                      )
                    }
                  >
                    {book.title}
                  </button>
                  {textbookMeta(book) && <span className="status">{textbookMeta(book)}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card" id="textbook-detail" tabIndex={-1} aria-label="Textbook details">
          <h2>Textbook details</h2>
          {selected === undefined ? (
            <p className="status">Choose a textbook from the list</p>
          ) : (
            <>
              <dl className="detail">
                <div>
                  <dt>Title</dt>
                  <dd>{selected.title}</dd>
                </div>
                <div>
                  <dt>Author</dt>
                  <dd>{selected.author || '—'}</dd>
                </div>
                <div>
                  <dt>Edition</dt>
                  <dd>{selected.edition || '—'}</dd>
                </div>
              </dl>
              <div className="log-actions">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  aria-label={`Edit textbook: ${selected.title}`}
                  onClick={() => edit(selected)}
                >
                  Edit
                </Button>
                <Button
                  type="button"
                  id="textbook-delete"
                  variant="outline"
                  disabled={busy}
                  aria-label={`Delete textbook: ${selected.title}`}
                  onClick={() => setConfirmingDelete(true)}
                >
                  Delete
                </Button>
                <DeleteConfirm
                  open={confirmingDelete}
                  title="Delete this textbook?"
                  description={selected.title}
                  onConfirm={() => remove(selected.id)}
                  onCancel={() => {
                    setConfirmingDelete(false);
                    setWantFocus('textbook-delete');
                  }}
                />
              </div>
            </>
          )}
        </section>
      </div>
      {selected && (
        <section className="card" aria-label={`${selected.title} contents`}>
          <TextbookContents
            key={selected.id}
            textbookId={selected.id}
            onTree={setContents}
            target={section?.exerciseId === undefined ? section : undefined}
          />
        </section>
      )}
      {selected && (
        <section className="card" aria-label={`${selected.title} exercises`}>
          <Exercises
            key={selected.id}
            textbook={selected}
            tree={contents?.textbookId === selected.id ? contents.tree : undefined}
            treeFailed={contents?.textbookId === selected.id && contents.failed}
            onDirty={setExerciseUnsaved}
            target={section}
          />
        </section>
      )}
      {selected && (
        <section className="card" aria-label={`${selected.title} important problems`}>
          <ImportantExercises
            key={selected.id}
            textbook={selected}
            tree={contents?.textbookId === selected.id ? contents.tree : undefined}
            treeFailed={contents?.textbookId === selected.id && contents.failed}
          />
        </section>
      )}
    </div>
  );
}
