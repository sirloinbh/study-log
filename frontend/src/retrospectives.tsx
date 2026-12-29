import { useQueryClient } from '@tanstack/react-query';
import React, { useEffect, useState } from 'react';

import { claudeTimeoutMs } from './claude-timeout';
import { BusyButton } from './components/busy-button/busy-button';
import { LoadingRegion } from './components/load-state/load-state';
import { addDays, readDateParam } from './components/period-nav/periods';
import { Button } from './components/ui/button';
import { ConfirmDialog } from './components/ui/confirm-dialog';
import { EmptyState } from './components/ui/empty-state';
import { Notice } from './components/ui/notice';
import { DeleteConfirm } from './delete-confirm';
import { clearDraft, readDraft, writeDraft } from './draft-storage';
import { type RequestError, requestJson } from './lib/api';
import { apiKey, useApiMutation, useApiQuery } from './lib/query';
import {
  kindLabels,
  periodTitle,
  type Retrospective,
  type RetrospectiveKind,
  retrospectiveLimit,
  type RetrospectivePeriod,
  shiftPeriod,
} from './retrospective';
import { useArrival, useReveal, useSearchTarget } from './search-target';
import { formatMinutes } from './study-logs-data';
import { StudyPattern } from './study-pattern';
import { AutosaveIndicator } from './ui-local/autosave-indicator';
import { StickyActionBar } from './ui-local/sticky-action-bar';
import { UnsavedChangesGuard } from './ui-local/unsaved-changes';
import { useActionBusy } from './use-action-busy';

const periodPath = '/api/retrospectives/period';
const recentPath = '/api/retrospectives';

type Notice = { kind: 'status' | 'error'; text: string } | undefined;

// Weekly and monthly retrospectives (#19): one per period, written next to a summary of that
// period's study, plus the latest ones to open again.
type Target = { key: string; kind: RetrospectiveKind; date: string };

export function RetrospectivesPage({ today }: { today: string }) {
  const { params, key } = useSearchTarget();
  const kind = params.get('kind');
  const target: Target | undefined =
    kind === 'weekly' || kind === 'monthly'
      ? { key, kind, date: readDateParam(params, today) }
      : undefined;
  return <Retrospectives today={today} target={target} />;
}

export function Retrospectives({
  today,
  target,
}: {
  today: string;
  /** The period the address names (a search result, #786). */
  target?: Target | undefined;
}) {
  const [kind, setKind] = useState<RetrospectiveKind>(target?.kind ?? 'weekly');
  // Any date inside the shown period.
  const [date, setDate] = useState(target?.date ?? today);
  // Unsaved text, tagged with its period (kind and first day) so another period never shows it
  // and coming back to this one does.
  // Unsaved texts by period (kind and first day), also kept in this browser (#659), so every period keeps its own text
  // and a reload does not lose it.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const putDraft = (key: string, value: string) => {
    setDrafts((current) => ({ ...current, [key]: value }));
    writeDraft(`retrospective:${key}`, value);
  };
  const dropDraft = (key: string) => {
    setDrafts((current) => {
      const { [key]: _gone, ...rest } = current;
      return rest;
    });
    clearDraft(`retrospective:${key}`);
  };
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<Notice>(undefined);
  const { busy, action, run } = useActionBusy();
  // Along the delete flow, as on the other screens (#65): the confirm button, the delete button
  // after a cancel, the heading once it is gone. Focused once the controls are enabled again.
  const [wantFocus, setWantFocus] = useState<string>();
  useEffect(() => {
    if (!wantFocus || busy) return;
    setWantFocus(undefined);
    document.getElementById(wantFocus)?.focus?.();
  }, [wantFocus, busy]);

  const client = useQueryClient();
  // One cached answer per kind and date, so a slow answer for another period is never shown as this one's.
  const periodQuery = useApiQuery<RetrospectivePeriod>(
    apiKey(periodPath, kind, date),
    `${periodPath}?kind=${kind}&date=${date}`,
  );
  // The recent list failing to load is shown as an error with a retry, never as an empty list.
  const recentQuery = useApiQuery<{ retrospectives: Retrospective[] }>(
    apiKey(recentPath),
    `${recentPath}?limit=20`,
  );
  const period = periodQuery.data;
  const error = periodQuery.error?.message;
  const recent = recentQuery.data?.retrospectives;
  const recentError = recentQuery.error?.message;
  const save = useApiMutation<
    { retrospective: Retrospective },
    { kind: RetrospectiveKind; from: string; body: string }
  >(({ kind: saved, from, body }) => ({
    path: `/api/retrospectives/${saved}/${from}`,
    method: 'PUT',
    body: { body },
  }));
  const del = useApiMutation<unknown, { kind: RetrospectiveKind; from: string }>(
    ({ kind: removed, from }) => ({
      path: `/api/retrospectives/${removed}/${from}`,
      method: 'DELETE',
    }),
  );
  const draftKey = period && `${period.kind}:${period.from}`;
  const stored = draftKey ? readDraft(`retrospective:${draftKey}`) : undefined;
  const text =
    (draftKey && drafts[draftKey]) ??
    (typeof stored === 'string' ? stored : (period?.retrospective?.body ?? ''));
  // Typed or drafted text that differs from what is saved for the shown period.
  const dirty = text !== (period?.retrospective?.body ?? '');
  const thisPeriod = period && today >= period.from && today <= period.to;

  // The date to open in the other kind: a week's Wednesday, so the month is the one most of the
  // week falls in; for a month, today when it is this month, otherwise its 1st.
  const switchDate = (shown: RetrospectivePeriod) =>
    shown.kind === 'weekly'
      ? addDays(shown.from, 3)
      : today >= shown.from && today <= shown.to
        ? today
        : shown.from;

  const go = (nextKind: RetrospectiveKind, nextDate: string) => {
    setKind(nextKind);
    setDate(nextDate);
    setConfirming(false);
    setNotice(undefined);
  };

  // The text typed for the period on the page is kept with that period.
  useArrival(target, (next) => go(next.kind, next.date));
  useReveal(
    target && period?.kind === target.kind && period.from <= target.date && target.date <= period.to
      ? 'retro-heading'
      : undefined,
    target?.key,
  );

  const change = async (name: string, request: () => Promise<void>) => {
    if (!period) return;
    await run(name, async () => {
      try {
        await request();
      } catch (failure) {
        setNotice({ kind: 'error', text: (failure as RequestError).message });
      } finally {
        setConfirming(false);
        // The period and the recent list are read again before the controls come back.
        await Promise.all([
          client.invalidateQueries({ queryKey: apiKey(periodPath) }),
          client.invalidateQueries({ queryKey: apiKey(recentPath) }),
          client.invalidateQueries({ queryKey: apiKey('/api/stats/patterns') }),
        ]);
      }
    });
  };

  const submit = (event: { preventDefault(): void }) => {
    event.preventDefault();
    if (!period) return;
    void change('save', async () => {
      const data = await save.mutateAsync({ kind: period.kind, from: period.from, body: text });
      // Show the saved text at once, not the old one until the reload comes back.
      client.setQueryData(apiKey(periodPath, kind, date), {
        ...period,
        retrospective: data.retrospective,
      });
      dropDraft(`${period.kind}:${period.from}`);
      setNotice({ kind: 'status', text: 'Saved' });
    });
  };

  // A draft from Claude (#362) fills the editor and saves nothing. The call can take minutes, so it
  // waits longer than the usual 30 seconds.
  const [replacing, setReplacing] = useState(false);
  const draftWithClaude = async () => {
    if (!period || !draftKey) return;
    await run('draft', async () => {
      setNotice(undefined);
      try {
        const result = await requestJson<{ draft: string }>(
          `/api/retrospectives/${period.kind}/${period.from}/draft`,
          { method: 'POST', body: {}, timeoutMs: claudeTimeoutMs },
        );
        putDraft(draftKey, result.draft);
        setNotice({ kind: 'status', text: 'Draft ready. Edit it, then save' });
      } catch (failure) {
        setNotice({ kind: 'error', text: (failure as RequestError).message });
      }
    });
  };
  const askDraft = () => (text.trim() ? setReplacing(true) : void draftWithClaude());

  const remove = () =>
    period &&
    change('delete', async () => {
      try {
        await del.mutateAsync({ kind: period.kind, from: period.from });
      } catch (failure) {
        setWantFocus((failure as RequestError).status === 404 ? 'retro-heading' : 'retro-delete');
        throw failure;
      }
      setWantFocus('retro-heading');
      client.setQueryData(apiKey(periodPath, kind, date), { ...period, retrospective: null });
      dropDraft(`${period.kind}:${period.from}`);
      setNotice({ kind: 'status', text: 'Deleted' });
    });

  return (
    <div className="retrospectives">
      <section className="card" aria-label="Write a retrospective">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Retrospective kind">
            {(['weekly', 'monthly'] as const).map((value) => (
              <Button
                key={value}
                type="button"
                variant={value === kind ? 'default' : 'outline'}
                aria-pressed={value === kind}
                disabled={busy}
                onClick={() => go(value, period ? switchDate(period) : date)}
              >
                {kindLabels[value]}
              </Button>
            ))}
          </div>
          <div className="actions">
            <Button
              type="button"
              variant="outline"
              aria-label={kind === 'weekly' ? 'Previous week' : 'Previous month'}
              disabled={busy || !period}
              onClick={() => period && go(kind, shiftPeriod(kind, period.from, -1))}
            >
              Previous
            </Button>
            {period && !thisPeriod && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => go(kind, today)}
              >
                {kind === 'weekly' ? 'This week' : 'This month'}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              aria-label={kind === 'weekly' ? 'Next week' : 'Next month'}
              disabled={busy || !period}
              onClick={() => period && go(kind, shiftPeriod(kind, period.from, 1))}
            >
              Next
            </Button>
          </div>
        </div>
        {/* A failed reload keeps the period already shown (and any typing) under the error. */}
        {error && (
          <p role="alert" className="error">
            Could not load the retrospective: {error}
          </p>
        )}
        {!period ? (
          !error && <LoadingRegion label="Loading the retrospective" shape="card" />
        ) : (
          <>
            <h2 id="retro-heading" tabIndex={-1}>
              {periodTitle(period.kind, period.from, period.to)} {kindLabels[period.kind]}{' '}
              retrospective
            </h2>
            <dl className="retro-summary" aria-label="Study in this period">
              <div>
                <dt>Study time</dt>
                <dd>{formatMinutes(period.summary.totalMinutes)}</dd>
              </div>
              <div>
                <dt>Study days</dt>
                <dd>{period.summary.studyDays}</dd>
              </div>
              <div>
                <dt>Study logs</dt>
                <dd>{period.summary.logs}</dd>
              </div>
              <div>
                <dt>Goals achieved</dt>
                <dd>
                  {period.summary.goalsChecked
                    ? `${period.summary.goalsAchieved} / ${period.summary.goalsChecked}`
                    : '—'}
                </dd>
              </div>
            </dl>
            <form className="log-form" onSubmit={submit}>
              <label className="wide">
                Retrospective
                <textarea
                  rows={8}
                  required
                  maxLength={retrospectiveLimit}
                  disabled={busy}
                  value={text}
                  onChange={(event) => {
                    setNotice(undefined);
                    if (draftKey) putDraft(draftKey, event.target.value);
                  }}
                />
              </label>
              <StickyActionBar className="wide">
                <BusyButton busy={action === 'save'} type="submit" disabled={busy}>
                  {period.retrospective ? 'Save changes' : 'Save'}
                </BusyButton>
                <BusyButton
                  busy={action === 'draft'}
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={askDraft}
                >
                  Draft with Claude
                </BusyButton>
                {period.retrospective && (
                  <>
                    <Button
                      type="button"
                      id="retro-delete"
                      variant="outline"
                      disabled={busy}
                      onClick={() => setConfirming(true)}
                    >
                      Delete
                    </Button>
                    <DeleteConfirm
                      open={confirming}
                      title="Delete this retrospective?"
                      description={`${period.from} to ${period.to}`}
                      onConfirm={() => {
                        return remove();
                      }}
                      onCancel={() => {
                        setConfirming(false);
                        setWantFocus('retro-delete');
                      }}
                    />
                  </>
                )}
                <AutosaveIndicator unsaved={dirty} />
              </StickyActionBar>
              <UnsavedChangesGuard dirty={dirty} />
            </form>
            {period.retrospective && (
              <p className="status">Last saved {period.retrospective.updatedAt}</p>
            )}
            <StudyPattern from={period.from} to={period.to} />
          </>
        )}
        <ConfirmDialog
          open={replacing}
          onOpenChange={setReplacing}
          title="Replace the text with a draft?"
          description="What is in the editor now is replaced by a draft from Claude. Nothing is saved until you press save."
          confirmLabel="Replace"
          destructive={false}
          onConfirm={() => draftWithClaude()}
        />
        {/* Always mounted so screen readers announce each new message. */}
        <Notice notice={notice} />
      </section>

      <section className="card" aria-label="Past retrospectives">
        <h2>Past retrospectives</h2>
        {recentError !== undefined && (
          <div role="alert" className="error">
            <p>Could not load the past retrospectives: {recentError}</p>
            <button type="button" onClick={() => void recentQuery.refetch()}>
              Retry loading the past retrospectives
            </button>
          </div>
        )}
        {recent === undefined ? (
          recentError === undefined && <LoadingRegion label="Loading the retrospectives" />
        ) : recent.length === 0 ? (
          <EmptyState title="No retrospectives yet" headingLevel="h3" />
        ) : (
          <ul className="log-list">
            {recent.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="book-title"
                  disabled={busy}
                  aria-current={
                    item.kind === kind && item.from === period?.from ? 'true' : undefined
                  }
                  onClick={() => go(item.kind, item.from)}
                >
                  {kindLabels[item.kind]} · {periodTitle(item.kind, item.from, item.to)}
                </button>
                <p className="log-memo retro-preview">{item.body}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
