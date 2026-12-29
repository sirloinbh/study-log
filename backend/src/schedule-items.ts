import { z } from 'zod/v4';

import { calendarDate, datePlusDays } from './dates.js';
import type { Db } from './study-logs.js';

// The `schedule_items` tool (project-standards#1721, docs/ai-tools.md): the planned study of a date range for
// the personal assistant in home. Titles come from the schedule, textbook and chapter names, never from a memo,
// an answer or an exercise body.
export const maxRangeDays = 62;
export const maxItems = 200;
const maxTitle = 60;

const day = calendarDate(z.string(), 'Use the YYYY-MM-DD format');

export const scheduleRange = z
  .object({ from: day, to: day })
  .refine((r) => r.from <= r.to, { error: '`from` must not be after `to`' })
  .refine((r) => r.to <= datePlusDays(r.from, maxRangeDays - 1), {
    error: `The range is at most ${maxRangeDays} days`,
  });

export type ScheduleItem = {
  id: string;
  kind: 'study';
  title: string;
  start: string;
  minutes: number | null;
  fixed: false;
  status: 'planned' | 'done';
  path: string;
};

export type ScheduleRows = {
  items: { id: number; date: string; minutes: number; title: string; done: boolean }[];
  reviews: { id: number; date: string; round: number; title: string; done: boolean }[];
  exercises: {
    id: number;
    date: string;
    step: number;
    number: string | null;
    textbook: string;
    chapter: string;
  }[];
};

const cut = (text: string) => (text.length > maxTitle ? `${text.slice(0, maxTitle - 1)}…` : text);

/** Maps the rows to the shared item shape: in date order, schedule items before reviews on the same day. */
export function toScheduleItems(rows: ScheduleRows): ScheduleItem[] {
  const items: ScheduleItem[] = [
    ...rows.items.map((r) => ({
      id: `schedule-item-${r.id}`,
      kind: 'study' as const,
      title: cut(r.title),
      start: r.date,
      minutes: r.minutes,
      fixed: false as const,
      status: r.done ? ('done' as const) : ('planned' as const),
      path: '/schedules',
    })),
    ...rows.reviews.map((r) => ({
      id: `review-${r.id}`,
      kind: 'study' as const,
      title: cut(`Review ${r.round}/5: ${r.title}`),
      start: r.date,
      minutes: null,
      fixed: false as const,
      status: r.done ? ('done' as const) : ('planned' as const),
      path: '/reviews',
    })),
    // An exercise review row exists only while it is open; the exercise id stands for it, as in the calendar sync.
    ...rows.exercises.map((r) => ({
      id: `exercise-review-${r.id}`,
      kind: 'study' as const,
      title: cut(
        `Exercise review ${r.step}/4: ${r.textbook}, ${r.chapter}${r.number ? ` #${r.number}` : ''}`,
      ),
      start: r.date,
      minutes: null,
      fixed: false as const,
      status: 'planned' as const,
      path: '/reviews',
    })),
  ];
  // A stable sort keeps the source order within a day.
  return items
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0))
    .slice(0, maxItems);
}

/**
 * The planned study of the range as of `today`. A schedule that fell behind is read as if its delay were already
 * applied (rule section 4 of schedule-rules.md, as `moveOverdueOfSchedules` does): a read never writes (#270, #754).
 */
export async function scheduleItems(db: Db, range: { from: string; to: string }, today: string) {
  const args = [range.from, range.to];
  // One after another: a transaction client must not run two queries at once.
  const items = await db.query<ScheduleRows['items'][number]>(
    `WITH behind AS (
         SELECT schedule_id, $3::date - min(item_date) AS days FROM schedule_items
         WHERE completed_on IS NULL AND item_date < $3::date
         GROUP BY schedule_id
       ), placed AS (
         SELECT i.id, i.schedule_id, i.target_minutes, i.completed_on,
           CASE WHEN i.completed_on IS NULL THEN i.item_date + COALESCE(b.days, 0) ELSE i.item_date END AS day
         FROM schedule_items i LEFT JOIN behind b ON b.schedule_id = i.schedule_id
       )
       SELECT p.id::int AS id, p.day::text AS date, p.target_minutes AS minutes, s.title,
         p.completed_on IS NOT NULL AS done
       FROM placed p JOIN schedules s ON s.id = p.schedule_id
       WHERE p.day BETWEEN $1::date AND $2::date
       ORDER BY p.day, p.id LIMIT ${maxItems}`,
    [...args, today],
  );
  const reviews = await db.query<ScheduleRows['reviews'][number]>(
    `SELECT r.id::int AS id, r.due_date::text AS date, r.round,
         COALESCE(c.title, t.title, 'Study of ' || l.study_date::text) AS title,
         r.completed_on IS NOT NULL AS done
       FROM reviews r
       JOIN study_logs l ON l.id = r.study_log_id
       LEFT JOIN textbooks t ON t.id = l.textbook_id
       LEFT JOIN textbook_contents c ON c.id = l.content_id
       WHERE r.due_date BETWEEN $1::date AND $2::date
       ORDER BY r.due_date, r.id LIMIT ${maxItems}`,
    args,
  );
  const exercises = await db.query<ScheduleRows['exercises'][number]>(
    `SELECT e.id::int AS id, r.due_date::text AS date, r.step, e.number, t.title AS textbook, c.title AS chapter
       FROM exercise_reviews r
       JOIN exercises e ON e.id = r.exercise_id
       JOIN textbooks t ON t.id = e.textbook_id
       JOIN textbook_contents c ON c.id = e.content_id
       WHERE r.due_date BETWEEN $1::date AND $2::date
       ORDER BY r.due_date, e.id LIMIT ${maxItems}`,
    args,
  );
  return {
    items: toScheduleItems({ items: items.rows, reviews: reviews.rows, exercises: exercises.rows }),
  };
}
