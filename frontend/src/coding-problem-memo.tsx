import { useState } from 'react';

import type { TableRow } from './coding';
import type { Change } from './coding-problem-detail';
import { BusyButton } from './components/busy-button/busy-button';
import { LoadingRegion } from './components/load-state/load-state';
import { Button } from './components/ui/button';
import { useDiscardQuestion } from './discard-question';
import { apiKey, useApiQuery } from './lib/query';
import { Memo } from './memo';
import { useReportDirty } from './use-report-dirty';

export const codingMemoLimit = 50000;

const memoField = 'coding-memo-text';
const memoEdit = 'coding-memo-edit';

// The memo of one problem (#556): Markdown, shown the way a study log memo is, so a pasted Claude
// answer keeps its headings, lists and code blocks. The text is saved exactly as typed or pasted.
// A problem that is not in the log yet is added together with its memo.
//
// The draft is kept here, above the loading states: a read that fails, or a status that adds the problem to the
// log meanwhile, must not take away what was typed (#766).
export function CodingProblemMemo({
  row,
  busy,
  action,
  change,
  onDirty,
}: {
  row: Pick<TableRow, 'problemId' | 'site' | 'problemKey' | 'title' | 'level'>;
  busy: boolean;
  action: string | undefined;
  change: Change;
  /** Told whether there is typed text that is not saved. */
  onDirty: (dirty: boolean) => void;
}) {
  // Reads the memo with the problem. The attempts panel reads the same address, so one request serves both.
  const detail = useApiQuery<{ problem: { memo: string } }>(
    apiKey('/api/coding', 'problem', row.problemId),
    `/api/coding/problems/${row.problemId}`,
    { staleTime: 0, enabled: row.problemId !== null },
  );
  const saved = row.problemId === null ? '' : detail.data?.problem.memo;
  // undefined while reading, the text while editing.
  const [draft, setDraft] = useState<string>();
  const dirty = draft !== undefined && draft !== (saved ?? '');
  useReportDirty(dirty, onDirty);
  const { ask, question } = useDiscardQuestion(
    memoField,
    `The memo for ${row.title} is not saved yet.`,
  );

  const save = async (event: { preventDefault(): void }) => {
    event.preventDefault();
    if (draft === undefined) return;
    const done = await change(
      'save-memo',
      row.problemId === null
        ? {
            path: '/api/coding/problems',
            method: 'POST',
            body: {
              site: row.site,
              problemKey: row.problemKey,
              title: row.title,
              ...(row.level === null ? {} : { level: row.level }),
              memo: draft,
            },
          }
        : {
            path: `/api/coding/problems/${row.problemId}/memo`,
            method: 'PUT',
            body: { memo: draft },
          },
      'Memo saved',
    );
    if (done) setDraft(undefined);
  };

  const loadError = detail.error && (
    <p role="alert" className="error">
      Could not load the memo: {detail.error.message}
    </p>
  );
  if (draft === undefined && saved === undefined)
    return loadError ?? <LoadingRegion label="Loading the memo" />;
  if (draft === undefined)
    return (
      <section className="coding-memo" aria-label={`Memo for ${row.title}`}>
        {question}
        <h4>Memo</h4>
        {loadError}
        {saved?.trim() ? <Memo text={saved} /> : <p className="status">No memo yet</p>}
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          id={memoEdit}
          aria-label={`${row.title} edit memo`}
          onClick={() => setDraft(saved ?? '')}
        >
          {saved ? 'Edit memo' : 'Write a memo'}
        </Button>
      </section>
    );
  return (
    <form
      className="coding-memo"
      aria-label={`Edit memo for ${row.title}`}
      onSubmit={(event) => void save(event)}
    >
      {question}
      {loadError}
      <label>
        Memo (Markdown)
        <textarea
          id={memoField}
          rows={12}
          maxLength={codingMemoLimit}
          className="field-sizing-content min-h-48 font-mono"
          disabled={busy}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
      </label>
      <div className="actions">
        <BusyButton busy={action === 'save-memo'} type="submit" disabled={busy}>
          Save memo
        </BusyButton>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => ask(dirty, () => setDraft(undefined), memoEdit)}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
