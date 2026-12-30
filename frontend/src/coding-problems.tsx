import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { type ImportResult, type SolvedProblem } from './coding';
import { CodingGoalDay } from './coding-goal-day';
import { CodingGoals } from './coding-goals';
import { CodingProblemForm } from './coding-problem-form';
import { CodingProblemTable } from './coding-problem-table';
import { BusyButton } from './components/busy-button/busy-button';
import { Notice } from './components/ui/notice';
import { useCreateKey } from './create-key';
import { type RequestError, requestJson } from './lib/api';
import { noticeOf } from './lib/notice-of';
import { apiKey, useApiMutation } from './lib/query';
import { useRefreshDueReviews } from './review-keys';
import { useSearchTarget } from './search-target';
import { UnsavedChangesGuard } from './ui-local/unsaved-changes';
import { useActionBusy } from './use-action-busy';

// `drawer` is the problem whose drawer the change was made in; its message shows there while it is open (#766).
type Notice = { kind: 'status' | 'alert'; text: string; drawer?: string | undefined } | undefined;

// The coding problem log (#368): the problems as tables by difficulty with the status set from the
// row (#555), add a problem with its first attempt, and the imports.
export function CodingProblemsPage({ today }: { today: string }) {
  // The table reads `?q=` itself. The key tells it to come into view when a search result brought it (#786).
  const { params, key } = useSearchTarget();
  return <CodingProblems today={today} searchKey={params.get('q') ? key : undefined} />;
}

export function CodingProblems({
  today,
  searchKey,
}: {
  today: string;
  searchKey?: string | undefined;
}) {
  const client = useQueryClient();
  // A study log made from an attempt can make a review due.
  const refreshDue = useRefreshDueReviews();
  const [notice, setNotice] = useState<Notice>(undefined);
  // The problem whose drawer is on the page.
  const [drawer, setDrawer] = useState<string>();
  const inDrawer = notice?.drawer !== undefined && notice.drawer === drawer;
  // Unsaved text in the Add a problem form and in the drawer. One guard asks for both (#810).
  const [formDirty, setFormDirty] = useState(false);
  const [drawerDirty, setDrawerDirty] = useState(false);
  const { busy, action, run } = useActionBusy();

  const send = useApiMutation<
    unknown,
    { path: string; method: string; body?: object; headers?: Record<string, string> }
  >((request) => request);
  const createKey = useCreateKey();

  // One change at a time, then the lists are read again while still busy. Resolves to whether it worked.
  const change = async (
    name: string,
    request: { path: string; method: string; body?: object; headers?: Record<string, string> },
    done: string,
    from?: string,
  ) => {
    return (
      (await run(name, async () => {
        setNotice(undefined);
        try {
          await send.mutateAsync(request);
          createKey.settle();
          setNotice({ kind: 'status', text: done, drawer: from });
          return true;
        } catch (failure) {
          createKey.settle(failure);
          setNotice({ kind: 'alert', text: (failure as RequestError).message, drawer: from });
          return false;
        } finally {
          await client.invalidateQueries({ queryKey: apiKey('/api/coding') });
          refreshDue();
        }
      })) ?? false
    );
  };

  const addProblem = (body: object) =>
    change(
      'add-problem',
      {
        path: '/api/coding/problems',
        method: 'POST',
        body,
        headers: createKey.headerFor(JSON.stringify(body)),
      },
      'Problem added',
    );

  // Reads from solved.ac without changing anything saved, so it only needs the one-at-a-time guard.
  const lookup = async (number: string): Promise<SolvedProblem | undefined> => {
    return (
      (await run('lookup', async () => {
        setNotice(undefined);
        try {
          const data = await requestJson<{ problem: SolvedProblem; source?: string }>(
            `/api/coding/solvedac/problems/${encodeURIComponent(number)}`,
          );
          setNotice({
            kind: 'status',
            text: `Filled in from ${data.source ?? 'solved.ac'}: ${data.problem.title}`,
          });
          return data.problem;
        } catch (failure) {
          setNotice({ kind: 'alert', text: (failure as RequestError).message });
          return undefined;
        }
      })) ?? undefined
    );
  };

  // The two imports differ only in the route and the wording.
  const importFrom = async (name: string, route: string, source: string) => {
    await run(name, async () => {
      setNotice(undefined);
      try {
        const result = await requestJson<ImportResult>(route, { method: 'POST' });
        setNotice({
          kind: 'status',
          text: `Imported from ${source}: ${result.added} added, ${result.skipped} already recorded`,
        });
      } catch (failure) {
        setNotice({ kind: 'alert', text: (failure as RequestError).message });
      } finally {
        await client.invalidateQueries({ queryKey: apiKey('/api/coding') });
      }
    });
  };
  const importSolved = () => importFrom('import', '/api/coding/solvedac/import', 'solved.ac');
  const importLeetCode = () =>
    importFrom('import-leetcode', '/api/coding/leetcode/import', 'LeetCode');

  return (
    <div className="coding">
      <Notice notice={inDrawer ? undefined : noticeOf(notice)} />
      <CodingGoalDay date={today} />
      <CodingGoals notify={setNotice} />
      <section className="card" aria-label="Add a problem">
        <h2>Add a problem</h2>
        <CodingProblemForm
          today={today}
          busy={busy}
          action={action}
          spinning={action === 'add-problem'}
          onSubmit={addProblem}
          onLookup={lookup}
          onDirty={setFormDirty}
        />
      </section>

      <section className="card" aria-label="Import">
        <h2>Import from solved.ac and LeetCode</h2>
        <p className="status">
          Adds the Baekjoon problems your solved.ac account has solved, or your recent accepted
          LeetCode submissions. Problems already recorded are skipped, so you can run either again.
        </p>
        <div className="actions">
          <BusyButton
            busy={action === 'import'}
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void importSolved()}
          >
            Import solved problems
          </BusyButton>
          <BusyButton
            busy={action === 'import-leetcode'}
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void importLeetCode()}
          >
            Import recent LeetCode submissions
          </BusyButton>
        </div>
      </section>

      <CodingProblemTable
        searchKey={searchKey}
        today={today}
        busy={busy}
        action={action}
        change={change}
        notice={inDrawer ? noticeOf(notice) : undefined}
        onDrawer={setDrawer}
        onDirty={setDrawerDirty}
      />
      <UnsavedChangesGuard dirty={formDirty || drawerDirty} />
    </div>
  );
}
