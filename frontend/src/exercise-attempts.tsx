import { useState } from 'react';

import { LoadingRegion } from './components/load-state/load-state';
import { Button } from './components/ui/button';
import { Notice } from './components/ui/notice';
import { useCreateKey } from './create-key';
import { DeleteConfirm } from './delete-confirm';
import { useDiscardQuestion } from './discard-question';
import type { ExerciseAttempt } from './exercise';
import { ExerciseFeedback } from './exercise-feedback';
import { noticeOf } from './lib/notice-of';
import { apiKey, useApiMutation, useApiQuery } from './lib/query';
import { type UnsavedField, useReportDirty, useUnsavedRows } from './use-report-dirty';

// How each try at one exercise went (#356): record "correct" or "wrong" (with a hint or not) and read
// the history, newest first. The list loads only when the panel is opened.
export function ExerciseAttempts({
  exerciseId,
  label,
  disabled = false,
  onDirty,
}: {
  exerciseId: number;
  label: string;
  disabled?: boolean;
  /** Told whether a solution typed for an attempt is not sent yet. */
  onDirty: (field: UnsavedField) => void;
}) {
  const [open, setOpen] = useState(false);
  const [hintUsed, setHintUsed] = useState(false);
  const [deleting, setDeleting] = useState<number | undefined>(undefined);
  const [message, setMessage] = useState<{ kind: 'status' | 'alert'; text: string } | undefined>();
  const { unsaved, report } = useUnsavedRows();
  useReportDirty<UnsavedField>(unsaved, onDirty);
  const { ask, question } = useDiscardQuestion('', 'The solution you typed is not sent yet.');

  const path = `/api/exercises/${exerciseId}/attempts`;
  const key = apiKey(path);
  const query = useApiQuery<{ attempts: ExerciseAttempt[] }>(key, path, {
    enabled: open,
    staleTime: 0,
  });
  // A retry of an attempt whose answer was lost must not move the review a second step (#770).
  const createKey = useCreateKey();
  const record = useApiMutation<unknown, 'correct' | 'wrong'>(
    (result) => {
      const body = { result, hintUsed };
      return { path, method: 'POST', body, headers: createKey.headerFor(JSON.stringify(body)) };
    },
    {
      invalidate: [key],
      onSuccess: () => {
        createKey.settle();
        setHintUsed(false);
        setMessage({ kind: 'status', text: 'Attempt recorded' });
      },
      onError: (error) => {
        createKey.settle(error);
        setMessage({ kind: 'alert', text: `Could not record the attempt: ${error.message}` });
      },
    },
  );
  const remove = useApiMutation<unknown, number>(
    (id) => ({ path: `/api/exercise-attempts/${id}`, method: 'DELETE' }),
    {
      invalidate: [key],
      onSuccess: () => setMessage({ kind: 'status', text: 'Attempt deleted' }),
      onError: (error) =>
        setMessage({ kind: 'alert', text: `Could not delete the attempt: ${error.message}` }),
    },
  );

  const attempts = query.data?.attempts;
  return (
    <section className="exercise-attempts" aria-label={`${label} attempts`}>
      {question}
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        aria-expanded={open}
        aria-label={`${label} ${open ? 'hide attempts' : 'show attempts'}`}
        onClick={() => ask(unsaved, () => setOpen(!open))}
      >
        {open ? 'Hide attempts' : 'Attempts'}
      </Button>
      {open && (
        <>
          <div className="log-actions">
            <label>
              <input
                type="checkbox"
                checked={hintUsed}
                onChange={(event) => setHintUsed(event.target.checked)}
              />{' '}
              I used a hint
            </label>
            <Button
              type="button"
              disabled={record.isPending}
              aria-label={`${label} record correct`}
              onClick={() => record.mutate('correct')}
            >
              Correct
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={record.isPending}
              aria-label={`${label} record wrong`}
              onClick={() => record.mutate('wrong')}
            >
              Wrong
            </Button>
          </div>
          <Notice notice={noticeOf(message)} />
          {query.error && attempts === undefined ? (
            <p role="alert" className="error">
              Could not load the attempts: {query.error.message}
            </p>
          ) : attempts === undefined ? (
            <LoadingRegion label="Loading the attempts" shape="card" />
          ) : attempts.length === 0 ? (
            <p className="status">No attempts yet</p>
          ) : (
            <ul className="attempt-list">
              {attempts.map((attempt) => (
                <li key={attempt.id}>
                  <span>
                    {attempt.date} · {attempt.result === 'correct' ? 'Correct' : 'Wrong'}
                    {attempt.hintUsed ? ' · hint used' : ''}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={`${label} delete attempt of ${attempt.date}`}
                    onClick={() => setDeleting(attempt.id)}
                  >
                    Delete
                  </Button>
                  <ExerciseFeedback
                    attemptId={attempt.id}
                    label={`${label} attempt of ${attempt.date}`}
                    items={attempt.feedback ?? []}
                    onSaved={() => void query.refetch()}
                    onDirty={(field) => report(attempt.id, field)}
                  />
                </li>
              ))}
            </ul>
          )}
          <DeleteConfirm
            open={deleting !== undefined}
            title="Delete this attempt?"
            onCancel={() => setDeleting(undefined)}
            onConfirm={async () => {
              const id = deleting;
              setDeleting(undefined);
              if (id !== undefined) await remove.mutateAsync(id).catch(() => undefined);
            }}
          />
        </>
      )}
    </section>
  );
}
