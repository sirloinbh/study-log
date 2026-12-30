import type { RequestHandler } from 'express';
import type { Pool } from 'pg';
import type { z } from 'zod/v4';

import { inTransaction } from '../sql.js';
import { currentUserId, runAsUser } from '../user-scope.js';
import {
  completeItem,
  lastDayAfterMove,
  lockSchedules,
  moveItem,
  moveItemAndLater,
  moveOverdueOfSchedules,
  overdueScheduleIds,
  reopenItem,
} from './item-queries.js';
import { chapterDays, daysInPeriod, type PlannedItem } from './plan.js';
import {
  type Db,
  insertItemContents,
  insertItems,
  insertSchedule,
  type ItemState,
  loadSchedule,
  shareLockTextbook,
  textbookExists,
  topLevelChapterIds,
} from './queries.js';
import type { moveInput, scheduleCreateInput } from './schemas.js';

// The rules of schedules (#607, docs/decisions/schedule-rules.md). Functions that take a client run inside the
// caller's transaction; the ones that answer `{ status, body }` change nothing when the status is 4xx.

export type Reply = { status: number; body: unknown };
export type CreateInput = z.infer<typeof scheduleCreateInput>;
export type MoveInput = z.infer<typeof moveInput>;

export const notFound = { error: 'Schedule not found' };
export const itemNotFound = { error: 'Schedule item not found' };

// For every day a move touches: far enough for any plan, near enough that repeated moves cannot run
// a date off the calendar.
export const maxMoveDays = 730;

/**
 * Why a schedule cannot start on these dates, or undefined. An item already overdue would be moved as soon as
 * the schedule is read (rule section 4); years further on are not published, and asking for them would only spend
 * the API's daily calls, again on every request, since an empty year is not kept (rule sections 3, 6).
 */
export function createDateError(input: Pick<CreateInput, 'startDate' | 'endDate'>, today: string) {
  if (input.startDate < today) return 'The start date must be today or later';
  if (Number(input.endDate.slice(0, 4)) > Number(today.slice(0, 4)) + 1)
    return 'The end date can be at most the end of next year';
  return undefined;
}

type ChapterRange = NonNullable<CreateInput['chapters']>;

// The chapters of the range in book order, or why there are none. A chapter is a top-level entry of
// the contents (rule section 2), so a section or another book's chapter is not found here.
export async function chaptersInRange(
  db: Db,
  { textbookId, fromContentId, toContentId }: ChapterRange,
): Promise<{ ids: number[] } | { error: string }> {
  if (!(await textbookExists(db, textbookId))) return { error: 'Textbook not found' };
  const ids = await topLevelChapterIds(db, textbookId);
  if (ids.length === 0)
    return { error: 'The contents have no chapters, so a chapter schedule cannot be made' };
  const from = fromContentId === null ? 0 : ids.indexOf(fromContentId);
  const to = toContentId === null ? ids.length - 1 : ids.indexOf(toContentId);
  if (from < 0 || to < 0) return { error: 'Chapter not found' };
  if (from > to) return { error: 'The last chapter must come after the first chapter' };
  return { ids: ids.slice(from, to + 1) };
}

/**
 * Saves the schedule, its days and, for a chapter schedule, the chapters of each day. `audit` runs once the
 * rows are in, with the new id. Answers 400 when the chapter range no longer works under the lock.
 */
export async function createSchedule(
  client: Db,
  input: CreateInput,
  items: PlannedItem[],
  audit: (id: number) => Promise<void>,
): Promise<Reply> {
  let chapterIds: number[] = [];
  if (input.chapters) {
    await shareLockTextbook(client, input.chapters.textbookId);
    const chosen = await chaptersInRange(client, input.chapters);
    if ('error' in chosen) return { status: 400, body: { error: chosen.error } };
    chapterIds = chosen.ids;
  }
  const id = await insertSchedule(client, {
    ...input,
    textbookId: input.chapters?.textbookId ?? null,
  });
  const saved = await insertItems(client, id, items);
  if (input.chapters) {
    const idOfDate = new Map(saved.map((row) => [row.date, row.id]));
    const days = chapterDays(
      items.map((item) => item.targetMinutes),
      chapterIds.length,
    );
    const pairs = days.flatMap((chapters, day) => {
      const date = items[day]?.date;
      const itemId = date === undefined ? undefined : idOfDate.get(date);
      return chapters.map((chapter) => [itemId, chapterIds[chapter], chapter]);
    });
    await insertItemContents(client, input.chapters.textbookId, pairs);
  }
  await audit(id);
  return { status: 201, body: await loadSchedule(client, id) };
}

// The three changes to one day. Each answers a refusal, or nothing when it changed the day.
type Change = Promise<Reply | void>;

export async function completeDay(client: Db, id: number, item: ItemState, date: string): Change {
  if (item.completedOn) return { status: 409, body: { error: 'This item is already completed' } };
  // A day reopened from the past goes back to its date and the day it was done, as if never
  // reopened (#165): the reopening was most likely a mistake, and nothing else undoes it.
  await completeItem(client, id, date);
}

export async function reopenDay(client: Db, id: number, item: ItemState, date: string): Change {
  if (!item.completedOn) return { status: 409, body: { error: 'This item is not completed' } };
  // A day already past comes to today by itself: one mistaken click must not push the whole
  // schedule by however long ago it was done. Where it was is kept, so completing it again
  // puts it back (rule section 4, #165).
  await reopenItem(client, id, date);
}

export async function moveDay(
  client: Db,
  id: number,
  item: ItemState,
  today: string,
  input: MoveInput,
): Change {
  if (item.completedOn) return { status: 409, body: { error: 'A completed item cannot be moved' } };
  if (input.date < today)
    return { status: 400, body: { error: 'The date must be today or later' } };
  if (daysInPeriod(today, input.date) > maxMoveDays)
    return {
      status: 400,
      body: { error: `The date must be within ${maxMoveDays} days from today` },
    };
  if (!input.withLater) return void (await moveItem(client, id, input.date));
  const last = await lastDayAfterMove(client, id, input.date, item.date);
  if (daysInPeriod(today, last) > maxMoveDays)
    return {
      status: 400,
      body: {
        error: `The schedule items moved along must also be within ${maxMoveDays} days from today`,
      },
    };
  await moveItemAndLater(client, id, input.date, item.date);
}

// Moves the open days of every schedule that fell behind, or of one (rule section 4): one batched
// statement in one transaction, outside any read (#270). Nothing is locked unless something is
// behind; the schedules are locked in id order, as a change to one day locks its own, and the move
// reads the dates only after the locks are held, so a concurrent catch-up never moves them twice.
export async function catchUp(pool: Pool, today: string, scheduleId?: number) {
  const ids = await overdueScheduleIds(pool, today, scheduleId);
  if (ids.length === 0) return;
  await inTransaction(pool, async (client) => {
    await lockSchedules(client, ids);
    await moveOverdueOfSchedules(client, ids, today);
  });
}

// Runs catchUp once per service day, after the response of the first /api request of the day, so
// no read waits for it or writes (#270, rule section 4). A day's list can therefore be one request
// behind. If it fails, the day is not marked and the next request tries again.
// Each user has their own day and run (#756): with row-level security a run moves only the days of the user it runs as.
export function dailyCatchUp(pool: Pool, today: () => string): RequestHandler {
  const doneOn = new Map<string, string>();
  const running = new Set<string>();
  return (_req, res, next) => {
    const day = today();
    // The user is taken now: when the response closes, the request's context may be gone.
    const userId = currentUserId();
    const who = userId ?? '';
    if (doneOn.get(who) !== day && !running.has(who)) {
      running.add(who);
      const run = () => catchUp(pool, day);
      res.once('close', () => {
        (userId === undefined ? run() : runAsUser(userId, run))
          .then(() => {
            doneOn.set(who, day);
          })
          .catch((error: unknown) => {
            console.error(
              JSON.stringify({
                time: new Date().toISOString(),
                level: 'error',
                event: 'schedule_catch_up_failed',
                message: error instanceof Error ? error.message : String(error),
              }),
            );
          })
          .finally(() => {
            running.delete(who);
          });
      });
    }
    next();
  };
}
