import { useState } from 'react';

import { type Attempt, codingLimits, resultLabels } from './coding';
import type { Change } from './coding-problem-detail';
import { BusyButton } from './components/busy-button/busy-button';
import { Button } from './components/ui/button';
import { useDiscardQuestion } from './discard-question';
import { apiKey, useApiQuery } from './lib/query';
import { useReportDirty } from './use-report-dirty';

const codeField = 'coding-code-text';
const codeEdit = 'coding-code-edit';

// The answer code of each attempt (#557). The latest attempt's code is edited from the problem's
// row; the code of earlier attempts is listed under it, so each solve keeps its own code.
//
// An open draft stays with the attempt it was started on: adding an attempt meanwhile neither drops the text nor
// moves it to the new attempt. Only when that attempt is deleted does the text go to the latest one (#766).
export function CodingProblemCode({
  problem,
  busy,
  action,
  change,
  onDirty,
}: {
  problem: { id: number; title: string };
  busy: boolean;
  action: string | undefined;
  change: Change;
  /** Told whether there is typed code that is not saved. */
  onDirty: (dirty: boolean) => void;
}) {
  // The attempts panel reads the same address, so one request serves both.
  const detail = useApiQuery<{ attempts: Attempt[] }>(
    apiKey('/api/coding', 'problem', problem.id),
    `/api/coding/problems/${problem.id}`,
    { staleTime: 0 },
  );
  const attempts = detail.data?.attempts;
  // undefined while reading, the text and its attempt while editing.
  const [draft, setDraft] = useState<{ attemptId: number; code: string }>();
  const latest = attempts?.[0];
  const edited = attempts?.find((attempt) => attempt.id === draft?.attemptId) ?? latest;
  const dirty = draft !== undefined && draft.code !== (edited?.code ?? '');
  useReportDirty(dirty, onDirty);
  const { ask, question } = useDiscardQuestion(
    codeField,
    `The code for ${problem.title} is not saved yet.`,
  );
  if (!attempts) return null;
  const withCode = attempts
    .slice(1)
    .filter((attempt) => attempt.code !== '' && attempt.id !== edited?.id);
  return (
    <section className="coding-code-panel" aria-label={`Answer code for ${problem.title}`}>
      {question}
      <h4>Answer code</h4>
      {edited === undefined ? (
        <p className="status">Set a status first: the code belongs to an attempt.</p>
      ) : (
        <AttemptCode
          attempt={edited}
          latest={edited.id === latest?.id}
          draft={draft?.code}
          onDraft={(code) =>
            setDraft(code === undefined ? undefined : { attemptId: edited.id, code })
          }
          onCancel={() => ask(dirty, () => setDraft(undefined), codeEdit)}
          title={problem.title}
          busy={busy}
          action={action}
          change={change}
        />
      )}
      {withCode.length > 0 && (
        <>
          <h5>Earlier attempts</h5>
          <ul className="coding-earlier-code">
            {withCode.map((attempt) => (
              <li key={attempt.id}>
                <p className="log-head">
                  <span className="log-date">{attempt.date}</span>
                  <span>{resultLabels[attempt.result]}</span>
                  {attempt.language && <span>{attempt.language}</span>}
                </p>
                <CodeBlock code={attempt.code} label={`${attempt.date} attempt`} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function AttemptCode({
  attempt,
  latest,
  draft,
  onDraft,
  onCancel,
  title,
  busy,
  action,
  change,
}: {
  attempt: Attempt;
  latest: boolean;
  draft: string | undefined;
  onDraft: (code: string | undefined) => void;
  onCancel: () => void;
  title: string;
  busy: boolean;
  action: string | undefined;
  change: Change;
}) {
  const tooLong = draft !== undefined && draft.length > codingLimits.code;

  const save = async (event: { preventDefault(): void }) => {
    event.preventDefault();
    if (draft === undefined || tooLong) return;
    const done = await change(
      'save-code',
      {
        path: `/api/coding/attempts/${attempt.id}`,
        method: 'PUT',
        body: {
          date: attempt.date,
          result: attempt.result,
          language: attempt.language,
          notes: attempt.notes,
          code: draft,
        },
      },
      'Code saved',
    );
    if (done) onDraft(undefined);
  };

  const head = (
    <p className="log-head">
      <span className="log-date">
        {latest ? 'Latest attempt' : 'Attempt'} {attempt.date}
      </span>
      {attempt.language && <span>{attempt.language}</span>}
    </p>
  );
  if (draft === undefined)
    return (
      <div>
        {head}
        {attempt.code ? (
          <CodeBlock code={attempt.code} label="latest attempt" />
        ) : (
          <p className="status">No code yet</p>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          id={codeEdit}
          aria-label={`${title} edit code`}
          onClick={() => onDraft(attempt.code)}
        >
          {attempt.code ? 'Edit code' : 'Add code'}
        </Button>
      </div>
    );
  return (
    <form aria-label={`Edit code for ${title}`} onSubmit={(event) => void save(event)}>
      {head}
      <label>
        Code
        <textarea
          id={codeField}
          rows={14}
          wrap="off"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          className="coding-code-input font-mono"
          disabled={busy}
          value={draft}
          onChange={(event) => onDraft(event.target.value)}
        />
      </label>
      {tooLong && (
        <p role="alert" className="error">
          The code must be at most {codingLimits.code} characters (now {draft.length})
        </p>
      )}
      <div className="actions">
        <BusyButton busy={action === 'save-code'} type="submit" disabled={busy || tooLong}>
          Save code
        </BusyButton>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

// The code in a monospace block that keeps its tabs and spaces, with a button that copies it.
function CodeBlock({ code, label }: { code: string; label: string }) {
  const [copied, setCopied] = useState<'copied' | 'failed'>();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied('copied');
    } catch {
      setCopied('failed');
    }
  };
  return (
    <div className="coding-code">
      <pre>
        <code>{code}</code>
      </pre>
      <div className="actions">
        <Button
          type="button"
          variant="outline"
          aria-label={`Copy the code of the ${label}`}
          onClick={() => void copy()}
        >
          Copy code
        </Button>
        <span role="status" className="status">
          {copied === 'copied'
            ? 'Code copied'
            : copied === 'failed'
              ? 'Could not copy the code'
              : ''}
        </span>
      </div>
    </div>
  );
}
