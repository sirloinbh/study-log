import { useState } from 'react';

import {
  type Attempt,
  attemptBody,
  type AttemptDraft,
  draftOf,
  emptyAttempt,
  resultLabels,
  sameAttempt,
} from './coding';
import { AttemptFields } from './coding-attempt-fields';
import { BusyButton } from './components/busy-button/busy-button';
import { LoadingRegion } from './components/load-state/load-state';
import { Button } from './components/ui/button';
import { ConfirmDialog } from './components/ui/confirm-dialog';
import { useDiscardQuestion } from './discard-question';
import { apiKey, useApiQuery } from './lib/query';
import { type UnsavedField, useReportDirty } from './use-report-dirty';

// What the screen lets the detail do: run one change at a time and show its message.
export type Change = (
  name: string,
  request: { path: string; method: string; body?: object },
  done: string,
) => Promise<boolean>;

const addNotes = 'coding-add-notes';
const editNotes = 'coding-edit-notes';

// The attempts of one problem, with an add form, an editor and delete for each. A draft counts as unsaved once it
// differs from the form as it was opened (#808).
export function CodingProblemDetail({
  problem,
  today,
  busy,
  action,
  change,
  onDirty,
}: {
  problem: { id: number; title: string };
  today: string;
  busy: boolean;
  action: string | undefined;
  change: Change;
  /** Told which attempt form holds text that is not saved. */
  onDirty: (field: UnsavedField) => void;
}) {
  const detail = useApiQuery<{ attempts: Attempt[] }>(
    apiKey('/api/coding', 'problem', problem.id),
    `/api/coding/problems/${problem.id}`,
    { staleTime: 0 },
  );
  const [blank, setBlank] = useState(() => emptyAttempt(today));
  const [adding, setAdding] = useState(blank);
  const [editing, setEditing] = useState<{
    id: number;
    draft: AttemptDraft;
    baseline: AttemptDraft;
  }>();
  const attempts = detail.data?.attempts;
  // An attempt deleted elsewhere takes its editor off the page, so nothing is left to keep.
  const editDirty =
    editing !== undefined &&
    !sameAttempt(editing.draft, editing.baseline) &&
    (attempts?.some((attempt) => attempt.id === editing.id) ?? false);
  const addDirty = !sameAttempt(adding, blank);
  useReportDirty<UnsavedField>(editDirty ? editNotes : addDirty && addNotes, onDirty);
  const { ask, question } = useDiscardQuestion(
    editNotes,
    'The changes to this attempt are not saved yet.',
  );

  const startEdit = (attempt: Attempt) => {
    const draft = draftOf(attempt);
    setEditing({ id: attempt.id, draft, baseline: draft });
  };

  const add = async (event: { preventDefault(): void }) => {
    event.preventDefault();
    const saved = await change(
      'add-attempt',
      {
        path: `/api/coding/problems/${problem.id}/attempts`,
        method: 'POST',
        body: attemptBody(adding),
      },
      'Attempt added',
    );
    if (!saved) return;
    const next = emptyAttempt(today);
    setBlank(next);
    setAdding(next);
  };

  const save = async (event: { preventDefault(): void }) => {
    event.preventDefault();
    if (!editing) return;
    const saved = await change(
      'save-attempt',
      {
        path: `/api/coding/attempts/${editing.id}`,
        method: 'PUT',
        body: attemptBody(editing.draft),
      },
      'Attempt updated',
    );
    if (saved) setEditing(undefined);
  };

  return (
    <div className="coding-detail" aria-label={`Attempts for ${problem.title}`}>
      {question}
      {detail.error && (
        <p role="alert" className="error">
          Could not load the attempts: {detail.error.message}
        </p>
      )}
      {attempts === undefined ? (
        !detail.error && <LoadingRegion label="Loading the attempts" />
      ) : (
        <ul className="log-list">
          {attempts.map((attempt) =>
            editing?.id === attempt.id ? (
              <li key={attempt.id} className="editing">
                <form className="log-form coding-form" onSubmit={(event) => void save(event)}>
                  <AttemptFields
                    notesId={editNotes}
                    draft={editing.draft}
                    busy={busy}
                    onChange={(patch) =>
                      setEditing(
                        (current) =>
                          current && { ...current, draft: { ...current.draft, ...patch } },
                      )
                    }
                  />
                  <div className="actions wide">
                    <BusyButton busy={action === 'save-attempt'} type="submit" disabled={busy}>
                      Save attempt
                    </BusyButton>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        ask(
                          editDirty,
                          () => setEditing(undefined),
                          `coding-attempt-edit-${attempt.id}`,
                        )
                      }
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              </li>
            ) : (
              <li key={attempt.id}>
                <div className="log-head">
                  <span className="log-date">{attempt.date}</span>
                  <span>{resultLabels[attempt.result]}</span>
                  {attempt.language && <span>{attempt.language}</span>}
                </div>
                {attempt.notes && <p className="log-memo">{attempt.notes}</p>}
                <div className="log-actions">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    id={`coding-attempt-edit-${attempt.id}`}
                    aria-label={`${attempt.date} attempt edit`}
                    onClick={() => ask(editDirty, () => startEdit(attempt), editNotes)}
                  >
                    Edit
                  </Button>
                  <ConfirmDialog
                    title="Delete this attempt?"
                    description="The study log made from it, if any, stays."
                    onConfirm={() =>
                      change(
                        'delete-attempt',
                        { path: `/api/coding/attempts/${attempt.id}`, method: 'DELETE' },
                        'Attempt deleted',
                      )
                    }
                    trigger={
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        aria-label={`${attempt.date} attempt delete`}
                      >
                        Delete
                      </Button>
                    }
                  />
                </div>
              </li>
            ),
          )}
        </ul>
      )}
      <form
        className="log-form coding-form"
        onSubmit={(event) => void add(event)}
        aria-label="Add an attempt"
      >
        <AttemptFields
          notesId={addNotes}
          draft={adding}
          busy={busy}
          onChange={(patch) => setAdding((current) => ({ ...current, ...patch }))}
        />
        <div className="actions wide">
          <BusyButton busy={action === 'add-attempt'} type="submit" disabled={busy}>
            Add attempt
          </BusyButton>
        </div>
      </form>
    </div>
  );
}
