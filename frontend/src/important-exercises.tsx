import { useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';

import { LoadingRegion } from './components/load-state/load-state';
import { Button } from './components/ui/button';
import { NativeSelect } from './components/ui/native-select';
import { Notice } from './components/ui/notice';
import { contentPath, type Exercise } from './exercise';
import type { RequestError } from './lib/api';
import { noticeOf } from './lib/notice-of';
import { apiKey, useApiMutation, useApiQuery } from './lib/query';
import { contentLabel, type ContentNode, contentOptions, type Textbook } from './textbook';
import { useActionBusy } from './use-action-busy';
import { exercisesKeyPath } from './use-exercise-data';

type Notice = { kind: 'status' | 'alert'; text: string } | undefined;

// "1 Vectors > 1.2 Dot product · Problem 3": where an exercise is, for a list that spans chapters.
function importantLabel(tree: ContentNode[], exercise: Exercise) {
  const path = (contentPath(tree, exercise.contentId) ?? []).map(contentLabel).join(' > ');
  const number = exercise.number.trim()
    ? `Problem ${exercise.number.trim()}`
    : 'Unnumbered problem';
  return path ? `${path} · ${number}` : number;
}

// The textbook's important exercises (#27), across all chapters or within one chapter and its
// sections. It reads again when the exercises card changes an exercise (both lists share one key prefix).
export function ImportantExercises({
  textbook,
  tree,
  treeFailed,
}: {
  textbook: Textbook;
  tree?: ContentNode[] | undefined;
  treeFailed?: boolean;
}) {
  // 0 is the whole textbook.
  const [chosen, setChosen] = useState(0);
  const [notice, setNotice] = useState<Notice>(undefined);
  const { busy, run } = useActionBusy();
  const client = useQueryClient();

  const options = tree ? contentOptions(tree) : [];
  // The picked chapter, or the whole textbook when it was deleted.
  const scope = options.some((option) => option.id === chosen) ? chosen : 0;
  const url =
    `/api/textbooks/${textbook.id}/exercises?important=true` + (scope ? `&contentId=${scope}` : '');

  // One cached list per scope, always stale so picking a scope reads it again.
  const query = useApiQuery<{ exercises: Exercise[] }>(
    apiKey(exercisesKeyPath(textbook.id), 'important', scope),
    url,
    {
      enabled: tree !== undefined,
      staleTime: 0,
    },
  );
  const unmarkExercise = useApiMutation<unknown, number>((id) => ({
    path: `/api/exercises/${id}/important`,
    method: 'PATCH',
    body: { important: false },
  }));

  const exercises = query.data?.exercises;
  const error = query.error?.message;

  const unmark = async (exercise: Exercise, label: string) => {
    await run('busy', async () => {
      try {
        await unmarkExercise.mutateAsync(exercise.id);
        setNotice({ kind: 'status', text: `Removed the important mark from ${label}` });
      } catch (failure) {
        setNotice({ kind: 'alert', text: (failure as RequestError).message });
      } finally {
        await client.invalidateQueries({ queryKey: apiKey(exercisesKeyPath(textbook.id)) });
      }
    });
  };

  return (
    <div className="important-exercises">
      <div className="contents-head">
        <h3>Important problems</h3>
      </div>
      {treeFailed ? (
        <p className="status">
          Could not load the contents, so important problems cannot be gathered
        </p>
      ) : !tree ? (
        <LoadingRegion label="Loading the contents" shape="card" />
      ) : (
        <div className="log-form exercise-picker">
          <label className="wide">
            Scope
            <NativeSelect
              disabled={busy}
              value={scope}
              onChange={(event) => {
                setChosen(Number(event.target.value));
                setNotice(undefined);
              }}
            >
              <option value={0}>Whole textbook</option>
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </NativeSelect>
          </label>
        </div>
      )}
      <Notice notice={noticeOf(notice)} />
      {error && (
        <p role="alert" className="error">
          Could not load the important problems: {error}
        </p>
      )}
      {tree &&
        (exercises === undefined ? (
          !error && <LoadingRegion label="Loading the important problems" />
        ) : exercises.length === 0 ? (
          <p className="status">
            {scope ? 'No important problems in this section' : 'No important problems'}
          </p>
        ) : (
          <ul className="log-list exercise-list">
            {exercises.map((exercise) => {
              const label = importantLabel(tree, exercise);
              return (
                <li key={exercise.id}>
                  <div className="log-head">
                    <span className="log-date">{label}</span>
                  </div>
                  <p className="exercise-body">{exercise.body}</p>
                  <div className="log-actions">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      aria-label={`${label} unmark important`}
                      onClick={() => void unmark(exercise, label)}
                    >
                      Unmark important
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        ))}
    </div>
  );
}
