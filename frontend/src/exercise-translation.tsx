import { useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';

import { claudeTimeoutMs } from './claude-timeout';
import { LoadingRegion } from './components/load-state/load-state';
import { Button } from './components/ui/button';
import { Notice } from './components/ui/notice';
import type { ExerciseTranslation as Translation } from './exercise';
import { type RequestError, requestJson } from './lib/api';
import { noticeOf } from './lib/notice-of';
import { apiKey, useApiQuery } from './lib/query';
import { useActionBusy } from './use-action-busy';

type Notice = { exerciseId: number; kind: 'status' | 'alert'; text: string } | undefined;

// The Korean translation of one exercise and its answer, made by Claude on request (#31). State is
// tagged with its exercise, so opening another exercise's translation never shows this one's.
export function ExerciseTranslation({ exerciseId, label }: { exerciseId: number; label: string }) {
  const [notice, setNotice] = useState<Notice>(undefined);
  // One translation request at a time: it can take several seconds.
  const { busy, run } = useActionBusy();

  const client = useQueryClient();
  const path = `/api/exercises/${exerciseId}/translation`;
  // The key carries the exercise, so another exercise's translation is never shown as this one's.
  const query = useApiQuery<{ translation: Translation | null }>(apiKey(path), path, {
    staleTime: 0,
  });

  const translation = query.data?.translation;
  const error = query.error?.message;
  const shown = notice?.exerciseId === exerciseId ? notice : undefined;

  const translate = async () => {
    await run('busy', async () => {
      const id = exerciseId;
      setNotice({
        exerciseId: id,
        kind: 'status',
        text: 'Translating… this can take a few seconds',
      });
      try {
        const data = await requestJson<{ translation: Translation }>(
          `/api/exercises/${id}/translation`,
          // A JSON body: the API takes nothing else for this paid request.
          { method: 'POST', body: {}, timeoutMs: claudeTimeoutMs },
        );
        client.setQueryData(apiKey(`/api/exercises/${id}/translation`), {
          translation: data.translation,
        });
        setNotice({ exerciseId: id, kind: 'status', text: 'Translated' });
      } catch (failure) {
        setNotice({
          exerciseId: id,
          kind: 'alert',
          text: `Could not translate: ${(failure as RequestError).message}`,
        });
      }
    });
  };

  return (
    <section
      className="exercise-answer exercise-translation"
      aria-label={`${label} Korean translation`}
    >
      <p className="answer-label">Korean translation</p>
      {error && translation === undefined ? (
        <p role="alert" className="error">
          Could not load the translation: {error}
        </p>
      ) : translation === undefined ? (
        <LoadingRegion label="Loading the translation" shape="card" />
      ) : translation === null ? (
        <p className="status">Not translated yet</p>
      ) : (
        <>
          {translation.stale && (
            <p className="error">
              The problem or answer changed after it was translated. Translate it again
            </p>
          )}
          <p className="exercise-body" lang="ko">
            {translation.body}
          </p>
          {translation.answer !== null && (
            <>
              <p className="answer-label">Answer translation</p>
              <p className="exercise-body" lang="ko">
                {translation.answer}
              </p>
            </>
          )}
          <p className="status">
            AI translation ({translation.model}, {translation.updatedAt}) can be wrong. Check it
            against the original
          </p>
        </>
      )}
      <Button
        type="button"
        variant="outline"
        disabled={busy || (translation === undefined && !error)}
        aria-label={`${label} ${translation ? 'translate again' : 'translate'}`}
        onClick={() => void translate()}
      >
        {translation ? 'Translate again' : 'Translate'}
      </Button>
      <Notice notice={noticeOf(shown)} />
    </section>
  );
}
