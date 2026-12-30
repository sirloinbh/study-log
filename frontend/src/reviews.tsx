import React, { useCallback, useEffect, useRef, useState } from 'react';

import { CompletedText } from './components/achievement/completed-text';
import { BusyButton } from './components/busy-button/busy-button';
import { LoadingRegion } from './components/load-state/load-state';
import { SuccessCheckmark } from './components/success/success-checkmark';
import { Button } from './components/ui/button';
import { EmptyState } from './components/ui/empty-state';
import { Notice } from './components/ui/notice';
import { ExerciseReviewList } from './exercise-review-list';
import type { RequestError } from './lib/api';
import { plural } from './lib/format';
import { noticeOf } from './lib/notice-of';
import { apiKey, useApiMutation, useApiQuery } from './lib/query';
import { Memo } from './memo';
import { DateInput } from './picker-fields';
import {
  type ExerciseReview,
  groupReviews,
  overdueDays,
  type Review,
  type ReviewRange,
  reviewRanges,
  reviewTitle,
} from './review';
import { useRefreshDueReviews } from './review-keys';
import { GroupedList } from './ui-local/grouped-list';
import { SwipeAction } from './ui-local/swipe-action';
import { UndoToast } from './ui-local/undo-toast';
import { useActionBusy } from './use-action-busy';

// `reviewId` is the review an alert is about.
type Notice = { kind: 'status' | 'alert'; text: string; reviewId?: number } | undefined;
type Listed = { today: string; reviews: Review[]; exerciseReviews?: ExerciseReview[] };
type Completed = { next: { round: number; dueDate: string } | null };
type Moved = { dueDate: string };

// The date being typed for one review.
type Editor = { id: number; dueDate: string };

// How long Undo is offered. The completion is sent to the server only after this, or earlier when
// the person changes anything else, so Undo never has to reverse a completed round (review-rules.md).
const defaultUndoMs = 6000;

const headingId = 'reviews-today';
const dateInputId = 'review-due-date';
const completeId = (review: Review) => `review-complete-${review.id}`;
const snoozeId = (review: Review) => `review-snooze-${review.id}`;
const editId = (review: Review) => `review-edit-${review.id}`;
const rangeId = (range: ReviewRange) => `review-range-${range}`;
const reviewsPath = '/api/reviews';
const listPath = (range: ReviewRange) => `${reviewsPath}/${range}`;

// Reviews (#43, #45, #589): rounds not yet completed, up to today, this week or all of them, grouped
// as Overdue, Today and Upcoming. Overdue ones stay until they are completed. Completing cannot be
// undone once it is sent (docs/decisions/review-rules.md), so it is held back for `undoMs` behind an
// Undo toast, and the next round's date is shown right after it is sent, and can be changed like any other.
export function Reviews({ undoMs = defaultUndoMs }: { undoMs?: number } = {}) {
  const refreshDue = useRefreshDueReviews();
  const [range, setRange] = useState<ReviewRange>('today');
  const [editor, setEditor] = useState<Editor>();
  const [notice, setNotice] = useState<Notice>(undefined);
  // One change at a time, including the reload after it.
  const { busy, action, run: runBusy } = useActionBusy();
  // The element to focus once the change is done and the controls are enabled again.
  const [wantFocus, setWantFocus] = useState<string>();
  // The review shown as finished, and the one waiting behind Undo (a completion not sent yet).
  const [doneId, setDoneId] = useState<number>();
  const [undoOpen, setUndoOpen] = useState(false);
  const held = useRef<{ review: Review; timer: ReturnType<typeof setTimeout> } | undefined>(
    undefined,
  );

  // One cached list per range, so a slow answer for another range is never shown as this one's. Always
  // stale, so picking a range reads it again as it did before the query layer. While a failed list loads
  // again its error is hidden, so the same error coming back is announced again.
  const query = useApiQuery<Listed>(apiKey(reviewsPath, range), listPath(range), {
    staleTime: 0,
  });
  const { refetch } = query;
  const completeReview = useApiMutation<Completed, number>((id) => ({
    path: `${reviewsPath}/${id}/complete`,
  }));
  const snoozeReview = useApiMutation<Moved, number>((id) => ({
    path: `${reviewsPath}/${id}/snooze`,
  }));
  const moveReview = useApiMutation<Moved, { id: number; dueDate: string }>(({ id, dueDate }) => ({
    path: `${reviewsPath}/${id}/due-date`,
    method: 'PUT',
    body: { dueDate },
  }));
  // Reads the shown range again. Only the newest read counts, so a slower, older answer never brings
  // back a review just changed. Resolves with the reviews, or nothing when the read failed.
  const load = useCallback(async () => {
    const result = await refetch();
    return result.isError ? undefined : result.data?.reviews;
  }, [refetch]);

  // Back on the tab, which may have been left overnight or changed elsewhere (#142), the list matches
  // the badge again. While a change runs nothing is added: its own reload comes after it.
  useEffect(() => {
    if (busy) return;
    const onFocus = () => {
      // A review that leaves the list takes the focused control with it.
      const item = document.activeElement?.closest<HTMLElement>('[data-review-id]');
      if (!item) return void load();
      void load().then((reviews) => {
        const gone = reviews?.every((review) => String(review.id) !== item.dataset['reviewId']);
        // Unless focus has moved on to another control meanwhile. Nothing focused is not that: the
        // list may have rendered already and removed the control.
        const active = document.activeElement;
        const movedOn = active && active !== document.body && !item.contains(active);
        if (gone && !movedOn) setWantFocus(headingId);
      });
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [busy, load]);

  useEffect(() => {
    if (!wantFocus || busy) return;
    setWantFocus(undefined);
    // A review can leave the list with its button: moved out of the range, or changed elsewhere.
    (document.getElementById(wantFocus) ?? document.getElementById(headingId))?.focus?.();
  }, [wantFocus, busy]);

  const shown = query.data;
  const error = query.isFetching ? undefined : query.error?.message;
  const { heading, empty } = reviewRanges[range];

  // The review being given a new date left the list, changed elsewhere. Its form closes for good, or
  // it would come back with an old date when the review returns. This replaces an error about it, but
  // not one about another review. Focus is left to whoever moved it: see the tab return above.
  const editedGone = Boolean(
    shown && editor && shown.reviews.every((review) => review.id !== editor.id),
  );
  useEffect(() => {
    if (!editedGone) return;
    const closedId = editor?.id;
    setEditor(undefined);
    setNotice((current) =>
      current?.kind === 'alert' && current.reviewId !== closedId
        ? current
        : {
            kind: 'status',
            text: 'The review whose date you were changing left the list, so the input was closed',
          },
    );
  }, [editedGone, editor?.id]);

  // Runs one change, then reloads the list and has the badge count again. `done` is where focus
  // goes after it worked and `failed` after a failure that leaves the review in place. A 404 or
  // 409 means it was completed or removed elsewhere, so it leaves the list on the reload.
  const run = (
    name: string,
    reviewId: number,
    change: () => Promise<void>,
    done: string,
    failed: string,
  ) =>
    runBusy(name, async () => {
      // Cleared first, so the same message twice in a row is still announced.
      setNotice(undefined);
      try {
        await change();
        setWantFocus(done);
      } catch (failure) {
        const { message, status } = failure as RequestError;
        setNotice({ kind: 'alert', text: message, reviewId });
        const gone = status === 404 || status === 409;
        if (gone) setEditor(undefined);
        setWantFocus(gone ? headingId : failed);
      } finally {
        await load();
        refreshDue();
      }
    });

  // Loads a failed list again. The old error goes first, so the same one coming back is announced
  // again, and an earlier change's error goes unless a date form it belongs to is still open.
  const retry = () =>
    runBusy('retry', async () => {
      if (!editor) setNotice(undefined);
      setWantFocus(rangeId(range));
      await load();
    });

  // Focus moves on to the next row's Complete button (the one before it for the last row), or the
  // heading when no row is left.
  const nextFocus = (review: Review) => {
    const list = shown?.reviews ?? [];
    const index = list.findIndex((row) => row.id === review.id);
    const other = list[index + 1] ?? list[index - 1];
    return other ? completeId(other) : headingId;
  };

  const send = (review: Review) =>
    run(
      'complete',
      review.id,
      async () => {
        let next: Completed['next'];
        try {
          ({ next } = await completeReview.mutateAsync(review.id));
        } catch (failure) {
          // The row is a normal one again, so focus can go back to its button.
          setDoneId(undefined);
          throw failure;
        }
        setEditor(undefined);
        setNotice({
          kind: 'status',
          text: next
            ? `Review completed. The next review is on ${next.dueDate}`
            : 'Review completed. All reviews of this log are done',
        });
      },
      nextFocus(review),
      completeId(review),
    ).finally(() => setDoneId(undefined));

  // Sends the held completion now, if there is one.
  const flush = async () => {
    const current = held.current;
    if (!current) return;
    clearTimeout(current.timer);
    held.current = undefined;
    setUndoOpen(false);
    await send(current.review);
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  // Leaving the page sends what is held, so a finished review is not lost.
  useEffect(() => () => void flushRef.current(), []);
  // So is a tab that is hidden or closed, a locked phone or another app coming forward (#655).
  useEffect(() => {
    const send = () => void flushRef.current();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') send();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', send);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', send);
    };
  }, []);

  const complete = async (review: Review) => {
    // Without a held completion nothing is awaited, so the rest runs in the click itself.
    if (held.current) await flush();
    setNotice(undefined);
    setEditor(undefined);
    setDoneId(review.id);
    setUndoOpen(true);
    held.current = { review, timer: setTimeout(() => void flushRef.current(), undoMs) };
    setWantFocus(nextFocus(review));
  };

  const undo = () => {
    const current = held.current;
    if (!current) return;
    clearTimeout(current.timer);
    held.current = undefined;
    setUndoOpen(false);
    setDoneId(undefined);
    setNotice({
      kind: 'status',
      text: `Undone. The review is back, due ${current.review.dueDate}`,
    });
    setWantFocus(completeId(current.review));
  };

  // Ctrl+Z or Cmd+Z undoes the held completion, so a keyboard user need not tab to the toast, which is
  // past every row. Not while typing in a field, where it undoes the text (#656).
  const undoRef = useRef(undo);
  undoRef.current = undo;
  useEffect(() => {
    if (!undoOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'z' || !(event.ctrlKey || event.metaKey) || event.shiftKey)
        return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.closest('input, textarea, select'))
      )
        return;
      event.preventDefault();
      undoRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [undoOpen]);
  const snooze = async (review: Review) => {
    if (held.current) await flush();
    return run(
      'snooze',
      review.id,
      async () => {
        const { dueDate } = await snoozeReview.mutateAsync(review.id);
        setEditor(undefined);
        setNotice({ kind: 'status', text: `Postponed by a day. The new due date is ${dueDate}` });
      },
      snoozeId(review),
      snoozeId(review),
    );
  };

  const saveDate = (event: { preventDefault(): void }, review: Review) => {
    event.preventDefault();
    if (!editor) return;
    void flush().then(() =>
      run(
        'date',
        review.id,
        async () => {
          const { dueDate } = await moveReview.mutateAsync({
            id: review.id,
            dueDate: editor.dueDate,
          });
          setEditor(undefined);
          setNotice({ kind: 'status', text: `Changed the due date to ${dueDate}` });
        },
        editId(review),
        dateInputId,
      ),
    );
  };

  const pickRange = (next: ReviewRange) => {
    void flush();
    if (next === range) {
      // The range already shown: only a failed list has anything to gain, by trying again.
      if (error) void retry();
      return;
    }
    setRange(next);
    setEditor(undefined);
    setNotice(undefined);
  };

  const openEditor = (review: Review) => {
    void flush();
    setNotice(undefined);
    setEditor({ id: review.id, dueDate: review.dueDate });
    setWantFocus(dateInputId);
  };

  return (
    <div className="reviews">
      <section className="card" aria-label={heading}>
        <div className="log-actions" role="group" aria-label="View range">
          {(Object.keys(reviewRanges) as ReviewRange[]).map((key) => (
            <Button
              key={key}
              type="button"
              id={rangeId(key)}
              variant={key === range ? 'default' : 'outline'}
              aria-pressed={key === range}
              disabled={busy}
              onClick={() => pickRange(key)}
            >
              {reviewRanges[key].label}
            </Button>
          ))}
        </div>
        <h2 id={headingId} className="reviews-heading" tabIndex={-1}>
          {heading}
          {shown && shown.reviews.length > 0 ? ` (${shown.reviews.length})` : ''}
        </h2>
        <Notice notice={noticeOf(notice)} />
        {error && (
          <p role="alert" className="error">
            Could not load the reviews: {error}
          </p>
        )}
        {shown === undefined ? (
          !error && <LoadingRegion label="Loading the reviews" />
        ) : shown.reviews.length === 0 && !shown.exerciseReviews?.length ? (
          <EmptyState title={empty} headingLevel="h3" />
        ) : shown.reviews.length === 0 ? null : (
          <GroupedList
            groups={groupReviews(shown.reviews, shown.today)}
            itemKey={(review) => review.id}
            itemProps={(review) => ({
              'data-review-id': review.id,
              className: editor?.id === review.id ? 'editing' : undefined,
            })}
            renderItem={(review) => {
              const title = reviewTitle(review);
              const name = `${title} round ${review.round}`;
              const late = overdueDays(review.dueDate, shown.today);
              const finished = doneId === review.id;
              return (
                <SwipeAction
                  onSwipe={() => void complete(review)}
                  disabled={busy || finished || editor?.id === review.id}
                >
                  <div className="log-head">
                    <span className="log-date">
                      <CompletedText done={finished}>{title}</CompletedText>
                    </span>
                    <span className="badge">Round {review.round}</span>
                    {late > 0 && <span className="badge stopped">{plural(late, 'day')} late</span>}
                  </div>
                  <p className="status">
                    Studied {review.studyDate} · due {review.dueDate}
                  </p>
                  {review.memo.trim() && <Memo text={review.memo} clamp />}
                  {editor?.id === review.id ? (
                    <form className="log-form" onSubmit={(event) => saveDate(event, review)}>
                      <DateInput
                        text="New due date"
                        className="half"
                        id={dateInputId}
                        required
                        disabled={busy}
                        value={editor.dueDate}
                        onChange={(event) =>
                          setEditor({ id: review.id, dueDate: event.target.value })
                        }
                      />
                      <div className="actions wide">
                        <BusyButton
                          busy={action === 'date'}
                          type="submit"

                          disabled={busy}
                          aria-label={`Save due date: ${name}`}
                        >
                          Save
                        </BusyButton>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busy}
                          aria-label={`Cancel due date change: ${name}`}
                          onClick={() => {
                            setEditor(undefined);
                            setWantFocus(editId(review));
                          }}
                        >
                          Cancel
                        </Button>
                      </div>
                    </form>
                  ) : finished ? (
                    <p className="review-done">
                      <SuccessCheckmark decorative size={20} /> Completed
                    </p>
                  ) : (
                    <div className="log-actions">
                      <Button
                        type="button"

                        id={completeId(review)}
                        disabled={busy}
                        aria-label={`Complete review: ${name}`}
                        onClick={() => void complete(review)}
                      >
                        Complete review
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        id={snoozeId(review)}
                        disabled={busy}
                        aria-label={`Postpone a day: ${name}`}
                        onClick={() => void snooze(review)}
                      >
                        Postpone a day
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        id={editId(review)}
                        disabled={busy}
                        aria-label={`Change date: ${name}`}
                        onClick={() => openEditor(review)}
                      >
                        Change date
                      </Button>
                    </div>
                  )}
                </SwipeAction>
              );
            }}
          />
        )}
        {undoOpen && <UndoToast message="Review completed" hint="Ctrl+Z" onUndo={undo} />}
        {shown && (
          <ExerciseReviewList
            items={shown.exerciseReviews ?? []}
            today={shown.today}
            onChanged={() => {
              void load();
              refreshDue();
            }}
          />
        )}
      </section>
    </div>
  );
}
