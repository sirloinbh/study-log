import React, { useState } from 'react';

import { claudeTimeoutMs } from './claude-timeout';
import { BusyButton } from './components/busy-button/busy-button';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { NativeSelect } from './components/ui/native-select';
import { Notice } from './components/ui/notice';
import { useCreateKey } from './create-key';
import { useDiscardQuestion } from './discard-question';
import { type Exercise, exerciseLabel, exerciseLimits, matchExercise } from './exercise';
import { FileField } from './file-field';
import { type RequestError, requestForm } from './lib/api';
import { noticeOf } from './lib/notice-of';
import { type ApiRequest, useApiMutation } from './lib/query';
import { useActionBusy } from './use-action-busy';
import { type UnsavedField, useReportDirty } from './use-report-dirty';

type Kind = 'problems' | 'answers';
// What the API read from the file (#30). `body` is empty for an answers-only file.
type Item = { number: string; body: string; answer: string | null };

// One row of the review. Problems: saved when `include` is on. Answers: saved into `exerciseId`,
// or not at all when it is empty.
type ProblemRow = { key: number; include: boolean; number: string; body: string; answer: string };
type AnswerRow = { key: number; number: string; answer: string; exerciseId: string };
type Review = { kind: 'problems'; rows: ProblemRow[] } | { kind: 'answers'; rows: AnswerRow[] };

// Same bound as uploads (#28); the server checks it too.
const maxBytes = 20 * 1024 * 1024;
// The first text field of a review, where Keep editing goes back to.
const reviewField = 'extraction-text';
// The most the API takes in one save (app.ts).
const maxSaveBytes = 2 * 1024 * 1024;

// Reads the problems, or the answers, in one PDF or photo with Claude, shows them for review, and
// saves what the person keeps into the chapter at `url` (its exercises API). Rules:
// docs/decisions/extraction-rules.md. `onSaved` gets the message to show after a save.
export function ExerciseExtraction({
  url,
  exercises,
  disabled,
  onSaved,
  onClose,
  onDirty,
}: {
  url: string;
  exercises: Exercise[];
  disabled: boolean;
  onSaved: (message: string) => void;
  onClose: () => void;
  /** Told whether there is a review that is not saved. */
  onDirty: (field: UnsavedField) => void;
}) {
  const [kind, setKind] = useState<Kind>('problems');
  const [file, setFile] = useState<File>();
  const [review, setReview] = useState<Review>();
  const [notice, setNotice] = useState<{ kind: 'status' | 'alert'; text: string }>();
  const { busy: working, action, run } = useActionBusy();
  // Saving is a plain JSON write; the screen above reloads its list after onSaved.
  const saveRows = useApiMutation<unknown, ApiRequest>((request) => request);
  const createKey = useCreateKey();
  const busy = disabled || working;
  // Everything read is unsaved, not only what was edited: reading it again is another paid request (#808).
  const unsaved = review !== undefined && review.rows.length > 0 && reviewField;
  useReportDirty<UnsavedField>(unsaved, onDirty);
  const { ask, question } = useDiscardQuestion(
    reviewField,
    'What was read from the file is not saved yet.',
  );

  const submit = (event: { preventDefault(): void }) => {
    event.preventDefault();
    if (!file) return setNotice({ kind: 'alert', text: 'Choose a PDF or photo first' });
    if (file.size > maxBytes)
      return setNotice({ kind: 'alert', text: 'The file must be at most 20 MB' });
    ask(unsaved, () => void read(file));
  };

  const read = (file: File) =>
    run('read', async () => {
      setReview(undefined);
      setNotice({ kind: 'status', text: 'Reading the file… this can take a minute' });
      try {
        const form = new FormData();
        form.append('kind', kind);
        form.append('file', file);
        const { items } = await requestForm<{ items: Item[] }>(`${url}/extract`, form, {
          headers: { 'x-requested-with': 'study-log' },
          timeoutMs: claudeTimeoutMs,
        });
        setReview(
          kind === 'problems'
            ? {
                kind,
                rows: items.map((item, key) => ({
                  key,
                  include: true,
                  number: item.number,
                  body: item.body,
                  answer: item.answer ?? '',
                })),
              }
            : {
                kind,
                rows: items.map((item, key) => ({
                  key,
                  number: item.number,
                  answer: item.answer ?? '',
                  exerciseId: String(matchExercise(item.number, exercises)?.id ?? ''),
                })),
              },
        );
        setNotice({
          kind: 'status',
          text: items.length
            ? `Found ${items.length}. Check them before saving`
            : `No ${kind} were found in this file`,
        });
      } catch (failure) {
        setNotice({
          kind: 'alert',
          text: `Could not read the file: ${(failure as RequestError).message}`,
        });
      }
    });

  // A review belongs to what the file was read as; reading it as something else starts over.
  const changeKind = (next: Kind) => {
    setKind(next);
    setReview(undefined);
    setNotice(undefined);
  };

  const editProblem = (key: number, change: Partial<ProblemRow>) =>
    setReview((current) =>
      current?.kind === 'problems'
        ? {
            ...current,
            rows: current.rows.map((row) => (row.key === key ? { ...row, ...change } : row)),
          }
        : current,
    );
  const editAnswer = (key: number, change: Partial<AnswerRow>) =>
    setReview((current) =>
      current?.kind === 'answers'
        ? {
            ...current,
            rows: current.rows.map((row) => (row.key === key ? { ...row, ...change } : row)),
          }
        : current,
    );

  const kept =
    review?.kind === 'problems'
      ? review.rows.filter((row) => row.include)
      : (review?.rows.filter((row) => row.exerciseId !== '') ?? []);

  // Problems the browser can already tell are wrong; the server checks them again.
  const problems: string[] = [];
  if (review?.kind === 'problems') {
    if (kept.length && (kept as ProblemRow[]).some((row) => !row.body.trim()))
      problems.push('Every problem to save needs its text');
  } else if (review) {
    const ids = (kept as AnswerRow[]).map((row) => row.exerciseId);
    if (new Set(ids).size !== ids.length)
      problems.push('Two answers are matched to the same problem');
    if ((kept as AnswerRow[]).some((row) => !row.answer.trim()))
      problems.push('Every answer to save needs its text');
  }

  const save = async () => {
    if (!review || !kept.length || problems.length) return;
    const body =
      review.kind === 'problems'
        ? {
            exercises: review.rows
              .filter((row) => row.include)
              .map((row) => ({
                number: row.number,
                body: row.body,
                answer: row.answer.trim() ? row.answer : null,
              })),
          }
        : {
            answers: review.rows
              .filter((row) => row.exerciseId !== '')
              .map((row) => ({ exerciseId: Number(row.exerciseId), body: row.answer })),
          };
    if (new Blob([JSON.stringify(body)]).size > maxSaveBytes)
      return setNotice({
        kind: 'alert',
        text: 'This is too much to save at once. Untick some, save, then read the file again for the rest',
      });
    // `onSaved` runs once the request is over, so the caller may start its own busy action.
    let saved: string | undefined;
    await run('save', async () => {
      try {
        await saveRows.mutateAsync({
          path: review.kind === 'problems' ? `${url}/bulk` : `${url}/answers`,
          method: review.kind === 'problems' ? 'POST' : 'PUT',
          body,
          // A retry of an add whose answer was lost must not store the problems twice (#770).
          ...(review.kind === 'problems'
            ? { headers: createKey.headerFor(JSON.stringify(body)) }
            : {}),
        });
        createKey.settle();
        saved = `Saved ${kept.length} ${review.kind === 'problems' ? 'problem' : 'answer'}${kept.length === 1 ? '' : 's'}`;
      } catch (failure) {
        createKey.settle(failure);
        setNotice({ kind: 'alert', text: `Could not save: ${(failure as RequestError).message}` });
      }
    });
    if (saved) onSaved(saved);
  };

  return (
    <section className="exercise-extraction" aria-label="Read problems from a file">
      {question}
      <form className="log-form" onSubmit={submit}>
        <p className="wide content-form-heading">Read problems from a file</p>
        <p className="wide hint">
          Claude reads the file. Each reading is a paid request and can take up to a minute. Nothing
          is saved until you check the result.
        </p>
        <FileField
          className="wide"
          label="PDF or photo (up to 20 MB)"
          accept="application/pdf,.pdf,image/jpeg,.jpg,.jpeg,image/png,.png"
          file={file}
          disabled={busy}
          onFile={setFile}
        />
        <fieldset className="wide extraction-kind">
          <legend>The file holds</legend>
          <label className="check">
            <input
              type="radio"
              name="extraction-kind"
              disabled={busy}
              checked={kind === 'problems'}
              onChange={() => ask(unsaved, () => changeKind('problems'))}
            />
            Problems (with answers when they are shown)
          </label>
          <label className="check">
            <input
              type="radio"
              name="extraction-kind"
              disabled={busy}
              checked={kind === 'answers'}
              onChange={() => ask(unsaved, () => changeKind('answers'))}
            />
            Answers only, for problems already in this section
          </label>
        </fieldset>
        <div className="actions wide">
          <BusyButton busy={action === 'read'} type="submit" disabled={busy}>
            Read file
          </BusyButton>
          <Button type="button" variant="outline" disabled={working} onClick={onClose}>
            Close
          </Button>
        </div>
      </form>
      <Notice notice={noticeOf(notice)} />
      {review && review.rows.length > 0 && (
        <div className="extraction-review">
          <ol className="log-list">
            {review.kind === 'problems'
              ? review.rows.map((row, index) => {
                  const label = exerciseLabel(row, index);
                  return (
                    <li key={row.key}>
                      <fieldset className="log-form" disabled={busy}>
                        <legend>{label}</legend>
                        <label className="check wide">
                          <input
                            type="checkbox"
                            checked={row.include}
                            onChange={(event) =>
                              editProblem(row.key, { include: event.target.checked })
                            }
                          />
                          Save this one
                        </label>
                        <label>
                          Problem number
                          <Input
                            maxLength={exerciseLimits.number}
                            value={row.number}
                            onChange={(event) =>
                              editProblem(row.key, { number: event.target.value })
                            }
                          />
                        </label>
                        <label className="wide">
                          Problem text
                          <textarea
                            id={index === 0 ? reviewField : undefined}
                            rows={5}
                            value={row.body}
                            onChange={(event) => editProblem(row.key, { body: event.target.value })}
                          />
                        </label>
                        <label className="wide">
                          Answer (optional)
                          <textarea
                            rows={3}
                            value={row.answer}
                            onChange={(event) =>
                              editProblem(row.key, { answer: event.target.value })
                            }
                          />
                        </label>
                      </fieldset>
                    </li>
                  );
                })
              : review.rows.map((row, index) => {
                  const label = row.number.trim()
                    ? `Answer ${row.number.trim()}`
                    : `Answer #${index + 1}`;
                  return (
                    <li key={row.key}>
                      <fieldset className="log-form" disabled={busy}>
                        <legend>{label}</legend>
                        <label className="wide">
                          Save to
                          <NativeSelect
                            value={row.exerciseId}
                            onChange={(event) =>
                              editAnswer(row.key, { exerciseId: event.target.value })
                            }
                          >
                            <option value="">Don&apos;t save</option>
                            {exercises.map((exercise, place) => (
                              <option key={exercise.id} value={exercise.id}>
                                {exerciseLabel(exercise, place)}
                              </option>
                            ))}
                          </NativeSelect>
                        </label>
                        <label className="wide">
                          Answer
                          <textarea
                            id={index === 0 ? reviewField : undefined}
                            rows={3}
                            value={row.answer}
                            onChange={(event) =>
                              editAnswer(row.key, { answer: event.target.value })
                            }
                          />
                        </label>
                      </fieldset>
                    </li>
                  );
                })}
          </ol>
          {problems.length > 0 && (
            <ul className="error" role="alert">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          )}
          <div className="actions">
            <BusyButton
              busy={action === 'save'}
              type="button"

              disabled={busy || !kept.length || problems.length > 0}
              onClick={() => void save()}
            >
              {`Save ${kept.length} ${review.kind === 'problems' ? 'problem' : 'answer'}${kept.length === 1 ? '' : 's'}`}
            </BusyButton>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() =>
                ask(
                  unsaved,
                  () => {
                    setReview(undefined);
                    setNotice(undefined);
                  },
                  'exercise-read',
                )
              }
            >
              Discard
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
