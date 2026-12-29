import { act, fireEvent, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { claudeTimeoutMs } from './claude-timeout';
import { ExerciseExtraction } from './exercise-extraction';
import { ExerciseFeedback } from './exercise-feedback';
import { ExerciseTranslation } from './exercise-translation';
import { KeySentences } from './key-sentences';
import { render } from './test/render';
import { Textbooks } from './textbooks';

// #765: the server may take 240 seconds for a Claude answer, so these requests must outlive the usual 30.
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

// Reads answer at once; a write never answers and ends only when the screen aborts it.
function silentServer(reads: Record<string, unknown>) {
  const writes: { path: string; signal: AbortSignal }[] = [];
  vi.stubGlobal('fetch', (path: string, init: { method?: string; signal: AbortSignal }) => {
    if ((init.method ?? 'GET') === 'GET')
      return Promise.resolve(new Response(JSON.stringify(reads[path] ?? {})));
    writes.push({ path, signal: init.signal });
    return new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')));
    });
  });
  return writes;
}

const nothing = () => {};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const requests: {
  name: string;
  path: string;
  screen: ReactElement;
  reads?: Record<string, unknown>;
  ask: () => void;
}[] = [
  {
    name: 'file extraction',
    path: '/exercises/extract',
    screen: (
      <ExerciseExtraction
        url="/exercises"
        exercises={[]}
        disabled={false}
        onSaved={nothing}
        onClose={nothing}
        onDirty={nothing}
      />
    ),
    ask: () => {
      fireEvent.change(screen.getByLabelText('PDF or photo (up to 20 MB)'), {
        target: { files: [new File(['%PDF-1.7'], 'p.pdf', { type: 'application/pdf' })] },
      });
      press('Read file');
    },
  },
  {
    name: 'key sentences',
    path: '/key-sentences',
    screen: <KeySentences url="/key-sentences" onAdd={nothing} onClose={nothing} />,
    ask: () => {
      type('Section text', 'A vector space is a set.');
      press('Find sentences');
    },
  },
  {
    name: 'attempt feedback',
    path: '/api/exercise-attempts/7/feedback',
    screen: (
      <ExerciseFeedback attemptId={7} label="1.1" items={[]} onSaved={nothing} onDirty={nothing} />
    ),
    ask: () => {
      press('1.1 ask Claude');
      type('Your solution', 'my steps');
      press('1.1 get hint');
    },
  },
  {
    name: 'translation',
    path: '/api/exercises/3/translation',
    screen: <ExerciseTranslation exerciseId={3} label="1.1" />,
    reads: { '/api/exercises/3/translation': { translation: null } },
    ask: () => press('1.1 translate'),
  },
  {
    name: 'fill from a link',
    path: '/api/textbooks/from-link',
    screen: <Textbooks />,
    reads: { '/api/textbooks': { textbooks: [] } },
    ask: () => {
      type(/Fill in from a Yes24/, 'https://www.yes24.com/Product/Goods/1');
      press('Fill in');
    },
  },
];

test('the shared limit is above what the server allows a Claude call', () => {
  expect(claudeTimeoutMs).toBeGreaterThan(240_000);
});

test.each(requests)(
  '$name waits past 30 seconds and stops at the shared limit',
  async (request) => {
    const writes = silentServer(request.reads ?? {});
    render(request.screen);
    await pass(100);
    request.ask();
    await pass(0);
    expect(writes.map((write) => write.path)).toEqual([request.path]);

    // 100 ms of slack: the clock starts when the request is sent, just after the press.
    await pass(claudeTimeoutMs - 100);
    expect(writes[0]!.signal.aborted).toBe(false);
    expect(screen.queryByText(/The request timed out/)).not.toBeInTheDocument();

    await pass(100);
    expect(writes[0]!.signal.aborted).toBe(true);
    expect(screen.getByText(/The request timed out/)).toBeInTheDocument();
  },
);
