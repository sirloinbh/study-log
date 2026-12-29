import { useQueryClient } from '@tanstack/react-query';
import React, { useEffect, useMemo, useRef, useState } from 'react';

import { BusyButton } from './components/busy-button/busy-button';
import { Button } from './components/ui/button';
import { ConfirmDialog } from './components/ui/confirm-dialog';
import { Notice } from './components/ui/notice';
import { useCreateKey } from './create-key';
import { useDiscardQuestion } from './discard-question';
import { clearDraft, readDraft, writeDraft } from './draft-storage';
import type { RequestError } from './lib/api';
import { noticeOf } from './lib/notice-of';
import { apiKey, useApiMutation, useApiQuery } from './lib/query';
import { useRefreshDueReviews } from './review-keys';
import { StudyStreak } from './study-goal';
import { StudyLogFormView } from './study-log-form';
import { studyLogKey, useRefreshStudyLogs } from './study-log-keys';
import {
  emptyForm,
  statusFor,
  statusLabels,
  type StudyLog,
  type StudyLogDraft,
  type StudyLogForm,
} from './study-logs-data';
import { type ContentNode, contentOptions, type Textbook } from './textbook';
import { useActionBusy } from './use-action-busy';

const entryDraft = 'study-log-entry';

// The stored new entry, kept only when every field has the right type, so a stale or edited value cannot break the screen.
function readStoredEntry(today: string): StudyLogDraft | undefined {
  const value = readDraft(entryDraft);
  if (typeof value !== 'object' || value === null) return undefined;
  const v = value as Record<string, unknown>;
  const text = (key: string) => typeof v[key] === 'string';
  const orNumber = (key: string) => v[key] === null || typeof v[key] === 'number';
  const ok =
    text('studyDate') &&
    text('startTime') &&
    text('endTime') &&
    text('memo') &&
    text('status') &&
    text('studyType') &&
    (v['statusByHand'] === undefined || typeof v['statusByHand'] === 'boolean') &&
    orNumber('textbookId') &&
    orNumber('contentId') &&
    orNumber('understanding') &&
    (v['goalAchieved'] === null || typeof v['goalAchieved'] === 'boolean') &&
    Array.isArray(v['finishedContentIds']) &&
    v['finishedContentIds'].every((id) => typeof id === 'number');
  return ok ? { ...emptyForm(today), ...(v as unknown as StudyLogDraft) } : undefined;
}

type Notice = { kind: 'status' | 'alert'; text: string } | undefined;

// The Study log page: the entry form only (the recent list, search and calendar are on the History
// page, #478). `editId` opens the form with that log; `onEditEnd` hears when the edit is saved,
// cancelled or no longer possible. Each save attempt refreshes the due-review badge, since it can
// change which reviews are due.
export function StudyLogs({
  today,
  editId,
  onEditEnd,
}: {
  today: string;
  editId?: number | undefined;
  // `saved` is the status text when the edit ended with a save.
  onEditEnd?: (saved?: string) => void;
}) {
  const refreshDue = useRefreshDueReviews();
  // A new entry that was typed but not saved before a reload or a closed tab (#659).
  const [restored] = useState(() => readStoredEntry(today));
  const [form, setForm] = useState<StudyLogDraft>(() => restored ?? emptyForm(today));
  // The day a new entry was given as its date. A date that still equals it was not picked (#773).
  const [givenDate, setGivenDate] = useState(today);
  const [editingId, setEditingId] = useState<number | undefined>(undefined);
  // The unsaved new entry, restored after an edit is saved or cancelled.
  const [draft, setDraft] = useState<StudyLogDraft | undefined>(undefined);
  // The saved log an edit started from, to tell whether the form holds changes not saved yet (#588).
  // Cancel on an edit with unsaved changes asks first (#661).
  const [discarding, setDiscarding] = useState(false);
  const [baseline, setBaseline] = useState<StudyLogDraft | undefined>(undefined);
  // The version of the log an edit started from, and whether a save was refused because the log has a newer one (#768).
  const [opened, setOpened] = useState<string | undefined>(undefined);
  const [outdated, setOutdated] = useState(false);
  const { ask, question } = useDiscardQuestion(
    'study-log-date',
    'Loading the saved study log replaces what you typed here. Copy it first if you need it.',
  );
  const [notice, setNotice] = useState<Notice>(() =>
    restored ? { kind: 'status', text: 'Restored the entry you did not save' } : undefined,
  );
  // One request at a time: fields and action buttons are disabled while a save or delete is pending.
  const { busy, action, run } = useActionBusy();

  // Textbooks to link a log to. Without them the log is simply saved unlinked.
  const textbooksQuery = useApiQuery<{ textbooks: Textbook[] }>(
    apiKey('/api/textbooks'),
    '/api/textbooks',
  );
  const textbooks = useMemo(() => textbooksQuery.data?.textbooks ?? [], [textbooksQuery.data]);

  // Chapters of the selected textbook, flattened for the select. One cached list per textbook, so a
  // previous textbook's chapters never show while the new ones load.
  const chaptersQuery = useApiQuery<{ contents: ContentNode[] }>(
    apiKey('/api/textbooks', String(form.textbookId), 'contents'),
    `/api/textbooks/${form.textbookId}/contents`,
    { enabled: form.textbookId !== null },
  );
  const chapters = useMemo(
    () =>
      form.textbookId !== null && chaptersQuery.data
        ? contentOptions(chaptersQuery.data.contents)
        : [],
    [form.textbookId, chaptersQuery.data],
  );

  // The History page reads its list again the next time it opens.
  const reloadAll = useRefreshStudyLogs();
  const queryClient = useQueryClient();

  const createKey = useCreateKey();
  const saveLog = useApiMutation<
    unknown,
    { id?: number | undefined; body: StudyLogForm & { version?: string | undefined } }
  >(({ id, body }) => ({
    path: id === undefined ? '/api/study-logs' : `/api/study-logs/${id}`,
    method: id === undefined ? 'POST' : 'PUT',
    body,
    // A retry of an add whose answer was lost must not save the log twice.
    ...(id === undefined ? { headers: createKey.headerFor(JSON.stringify(body)) } : {}),
  }));

  // The form as it is shown and saved: with the status that follows the date and time until one is chosen (#772).
  const filled = (): StudyLogForm => {
    const { statusByHand, ...rest } = form;
    return statusByHand ? rest : { ...rest, status: statusFor(rest) };
  };

  // A change to the form takes back what was said about the last try.
  const patch = (changes: Partial<StudyLogForm>) => {
    setNotice(undefined);
    setForm((current) => ({
      ...current,
      ...changes,
      ...(changes.status === undefined ? {} : { statusByHand: true }),
    }));
  };

  const leaveEdit = (saved?: string) => {
    setForm(draft ?? emptyForm(today));
    setDraft(undefined);
    setEditingId(undefined);
    setOutdated(false);
    onEditEnd?.(saved);
  };

  // `id` is the log the failed request targeted.
  const fail = (error: RequestError, id?: number) => {
    setNotice({ kind: 'alert', text: error.message });
    // The log may have been deleted elsewhere; show the server's current list. Only a 404 on the
    // log being edited ends the edit, so unsaved changes to another log survive.
    if (error.status === 409 && id !== undefined) setOutdated(true);
    if (error.status === 404 && id !== undefined && id === editingId) leaveEdit();
    reloadAll();
  };

  const save = async (event: { preventDefault(): void }) => {
    event.preventDefault();
    const body = filled();
    await run('save', async () => {
      try {
        const answer = await saveLog.mutateAsync({
          id: editingId,
          body: editingId === undefined ? body : { ...body, version: opened },
        });
        // The cached copy of an edited log is the saved one from here on, not the one before the edit (#764).
        if (editingId !== undefined) queryClient.setQueryData(studyLogKey(editingId), answer);
        createKey.settle();
        setNotice({
          kind: 'status',
          // The date is named when it is another day than today, so a wrong day is noticed (#773).
          text:
            editingId === undefined
              ? `Saved as ${statusLabels[body.status]}${body.studyDate === today ? '' : ` for ${body.studyDate}`}`
              : 'Updated',
        });
        // A new entry keeps its date for the next session of the same day.
        if (editingId === undefined) setForm(emptyForm(form.studyDate));
        else leaveEdit('Updated');
        reloadAll();
      } catch (error) {
        createKey.settle(error);
        fail(error as RequestError, editingId);
      } finally {
        refreshDue();
      }
    });
  };

  const edit = (log: StudyLog) => {
    if (editingId === undefined) setDraft(form);
    setEditingId(log.id);
    setNotice(undefined);
    const loaded: StudyLogDraft = {
      studyDate: log.studyDate,
      startTime: log.startTime,
      endTime: log.endTime,
      memo: log.memo,
      status: log.status,
      textbookId: log.textbookId,
      contentId: log.contentId,
      finishedContentIds: log.finishedContentIds,
      understanding: log.understanding,
      goalAchieved: log.goalAchieved,
      studyType: log.studyType,
      statusByHand: true,
    };
    setOpened(log.version);
    setOutdated(false);
    setBaseline(loaded);
    setForm(loaded);
    document.getElementById('study-log-date')?.focus?.();
  };

  // The log to edit comes from the address of the Study log page (`?edit=<id>`), so it is read from
  // the server instead of a list on this page. It fills the form once per id, and only from a read
  // that succeeded since this page opened: a cached copy may be older than the last save, and saving
  // it would write the old values back (#764).
  const target = useApiQuery<{ studyLog: StudyLog }>(
    studyLogKey(editId),
    `/api/study-logs/${editId}`,
    { enabled: editId !== undefined, staleTime: 0 },
  );
  const loaded = useRef<number | undefined>(undefined);
  const loadedLog =
    target.isSuccess && target.isFetchedAfterMount ? target.data.studyLog : undefined;
  useEffect(() => {
    if (editId === undefined) {
      loaded.current = undefined;
      return;
    }
    if (!loadedLog || loadedLog.id !== editId || loaded.current === editId) return;
    loaded.current = editId;
    edit(loadedLog);
    // `edit` only reads state that is current when a log arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId, loadedLog]);
  const reloadLog = () =>
    run('reload', async () => {
      const read = await target.refetch();
      if (read.data && !read.error) edit(read.data.studyLog);
      else
        setNotice({ kind: 'alert', text: read.error?.message ?? 'Could not load the study log' });
    });
  // A later refresh that fails does not take away a form that is already being edited.
  const loadFailure = editId !== undefined && editingId !== editId ? target.error : null;

  // A new entry is unsaved once anything but its date differs from an empty form; an edit, once it differs from the log.
  const dirty =
    editingId === undefined
      ? JSON.stringify({ ...form, studyDate: '' }) !== JSON.stringify(emptyForm(''))
      : baseline !== undefined && JSON.stringify(form) !== JSON.stringify(baseline);

  // The day changed while the page was open: a new entry nobody typed in moves on with it. A picked date stays, and an
  // entry with typed text keeps its date until it is saved or emptied.
  if (givenDate !== today && editingId === undefined && !dirty) {
    setGivenDate(today);
    if (form.studyDate === givenDate) setForm({ ...form, studyDate: today });
  }

  // The new entry is kept in this browser while it holds unsaved text; an edit is not (it starts from the saved log).
  useEffect(() => {
    if (editingId !== undefined) return;
    if (dirty) writeDraft(entryDraft, form);
    else clearDraft(entryDraft);
  }, [dirty, form, editingId]);

  // A log that cannot be loaded gets no form: saving it would add a new log under an edit address.
  if (loadFailure) {
    return (
      <div className="study-logs">
        <section className="card">
          <h2>Edit the study log</h2>
          <p role="alert" className="error">
            Could not load the study log to edit: {loadFailure.message}
          </p>
          <Button type="button" variant="outline" onClick={() => onEditEnd?.()}>
            Back to History
          </Button>
        </section>
      </div>
    );
  }

  return (
    <div className="study-logs">
      <StudyStreak />
      <section className="card">
        <h2>{editingId === undefined ? 'Add a study log' : 'Edit the study log'}</h2>
        <StudyLogFormView
          form={filled()}
          editing={editingId !== undefined}
          textbooks={textbooks}
          chapters={chapters}
          busy={busy}
          action={action}
          dirty={dirty}
          onPatch={patch}
          onSubmit={(event) => void save(event)}
          onCancel={() => (dirty ? setDiscarding(true) : leaveEdit())}
        />
        <ConfirmDialog
          open={discarding}
          onOpenChange={setDiscarding}
          title="Discard your changes?"
          description="The changes to this study log are not saved yet."
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          onConfirm={() => leaveEdit()}
        />
        {question}
        <Notice notice={noticeOf(notice)} />
        {outdated && (
          <BusyButton
            busy={action === 'reload'}
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => ask(dirty, () => void reloadLog(), 'study-log-date')}
          >
            Load the saved study log
          </BusyButton>
        )}
      </section>
    </div>
  );
}
