import { Router } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod/v4';

import { calendarDate, datePlusDays } from './dates.js';
import { firstRow } from './rows.js';
import { inSnapshot } from './sql.js';

export const statPeriods = ['week', 'month', '3months', 'all'] as const;
export type StatPeriod = (typeof statPeriods)[number];

export const statsPeriodQuery = z.object({
  period: z
    .enum(statPeriods, { error: 'The period must be this week, this month, last 3 months, or all' })
    .default('week'),
});

const textbookIdParam = z
  .string({ error: 'Invalid textbook ID' })
  .regex(/^[1-9]\d{0,14}$/, 'Invalid textbook ID')
  .transform(Number)
  .optional();

// Calendar arithmetic on YYYY-MM-DD strings in UTC, so no local time zone shifts a day.
const toDate = (day: string) => new Date(`${day}T00:00:00Z`);
const toDay = (date: Date) => date.toISOString().slice(0, 10);

// Weeks start on Sunday (#96, the user's choice; it was Monday before).
export const weekStart = (day: string) => datePlusDays(day, -toDate(day).getUTCDay());

// The longest series "all" returns, in days (about ten years). Study dates as early as year 1 are
// accepted, so without a bound one such log would make every request build hundreds of
// thousands of days. The all-time total still counts every log.
export const maxSeriesDays = 3653;

// The first day of a period ending today (#47). "Recent 3 months" starts the day after the same
// day three months back (a day missing in that month counts as its last day), so it spans three
// full months. "All" starts at the first counted log, or today when there is none, but no more
// than `maxSeriesDays` back.
export function periodStart(period: StatPeriod, today: string, firstLog?: string) {
  if (period === 'week') return weekStart(today);
  if (period === 'month') return `${today.slice(0, 8)}01`;
  if (period === 'all') {
    const earliest = datePlusDays(today, -(maxSeriesDays - 1));
    if (!firstLog || firstLog >= today) return today;
    return firstLog < earliest ? earliest : firstLog;
  }
  const [year = 0, month = 1, day = 1] = today.split('-').map(Number);
  const back = new Date(Date.UTC(year, month - 1 - 3, 1));
  const lastDay = new Date(Date.UTC(back.getUTCFullYear(), back.getUTCMonth() + 1, 0)).getUTCDate();
  back.setUTCDate(Math.min(day, lastDay));
  return datePlusDays(toDay(back), 1);
}

export const finishedContentsQuery = statsPeriodQuery.extend({ textbookId: textbookIdParam });

type FinishedDay = { date: string; chapters: number; sections: number };

// The entries finished per day from `from` to `to`, a day with none as 0. `firsts` has one row per
// entry: the date of its first finishing log and whether it is a chapter.
export function finishedPerDay(
  firsts: { date: string; chapter: boolean }[],
  from: string,
  to: string,
): FinishedDay[] {
  const days = new Map<string, FinishedDay>();
  for (let day = from; day <= to; day = datePlusDays(day, 1))
    days.set(day, { date: day, chapters: 0, sections: 0 });
  for (const row of firsts) {
    const day = days.get(row.date);
    if (day) day[row.chapter ? 'chapters' : 'sections'] += 1;
  }
  return [...days.values()];
}

// Sums of the finished-entry series by week or month, in order, like `bucket`.
export function bucketFinished(daily: FinishedDay[], keyOf: (date: string) => string) {
  const sums = new Map<string, { chapters: number; sections: number }>();
  for (const { date, chapters, sections } of daily) {
    const sum = sums.get(keyOf(date)) ?? { chapters: 0, sections: 0 };
    sum.chapters += chapters;
    sum.sections += sections;
    sums.set(keyOf(date), sum);
  }
  return [...sums].map(([key, sum]) => ({ key, ...sum }));
}

// Planned sessions have not been studied yet, so they do not count; later dates neither.
export const counted = `status <> 'planned' AND study_date <= $1`;

// The heatmap's weeks (#50): this week and the 52 before it, each from Sunday.
export const heatmapWeeks = 53;
export const heatmapStart = (today: string) =>
  datePlusDays(weekStart(today), -7 * (heatmapWeeks - 1));

// The study pattern of a set of sessions (#20): minutes per hour of the day, spread over the
// hours actually studied (20:30 to 22:00 gives 30 minutes to 20h and 60 to 21h; past midnight
// continues at 0h), and minutes per weekday of the session's date (Sunday first, #96).
export function studyPattern(
  sessions: { studyDate: string; startTime: string; durationMinutes: number }[],
) {
  const byHour = Array<number>(24).fill(0);
  const byWeekday = Array<number>(7).fill(0);
  for (const session of sessions) {
    const weekday = toDate(session.studyDate).getUTCDay();
    byWeekday[weekday] = (byWeekday[weekday] ?? 0) + session.durationMinutes;
    let minute = Number(session.startTime.slice(0, 2)) * 60 + Number(session.startTime.slice(3, 5));
    let left = session.durationMinutes;
    while (left > 0) {
      const hour = Math.floor(minute / 60) % 24;
      const inHour = Math.min(left, 60 - (minute % 60));
      byHour[hour] = (byHour[hour] ?? 0) + inHour;
      left -= inHour;
      minute += inHour;
    }
  }
  // The busiest hour and weekday, the earliest on a tie; none without any study.
  const top = (values: number[]) => {
    const most = Math.max(...values);
    return most > 0 ? values.indexOf(most) : null;
  };
  return {
    totalMinutes: byWeekday.reduce((sum, minutes) => sum + minutes, 0),
    byHour,
    byWeekday,
    topHour: top(byHour),
    topWeekday: top(byWeekday),
  };
}

// Whole percent of the rounds scheduled that were completed; none when nothing was scheduled.
export const completionRate = (completed: number, scheduled: number) =>
  scheduled ? Math.round((completed / scheduled) * 100) : null;

// The dates of a pattern request, within the years the other date APIs accept and at most
// `maxSeriesDays` long, like the stats series.
export const patternQuery = z
  .object({
    from: calendarDate(
      z.string({ error: 'The start date format is invalid' }),
      'The start date must be in YYYY-MM-DD format',
    ).optional(),
    to: calendarDate(
      z.string({ error: 'The end date format is invalid' }),
      'The end date must be in YYYY-MM-DD format',
    ).optional(),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    error: 'The start date cannot be after the end date',
  });

export const textbookQuery = z.object({ textbookId: textbookIdParam });

// Whole percent rounded down, so nearly all is not shown as all; none when there is nothing to count.
export const percentDown = (part: number, whole: number) =>
  whole ? Math.floor((part * 100) / whole) : null;

// Statistics: finished chapters and sections (#480, #481), reviews (#46), textbooks (#51), patterns (#20).
export function statsRoutes(pool: Pool, today: () => string) {
  const router = Router();

  // Chapters and sections finished (#480): /api/stats/finished-contents?period=&textbookId=
  // A top-level entry of a textbook is a chapter; any entry below one is a section. An entry counts
  // once, on the date of the first done log that finished it (not after today); a log finishes the
  // entries listed in study_log_contents. A book with no finished entries shows zeros.
  router.get('/finished-contents', async (req, res) => {
    const { period, textbookId } = finishedContentsQuery.parse(req.query);
    const bookId = textbookId ?? null;
    const to = today();
    const result = await inSnapshot(pool, async (db) => {
      if (bookId !== null) {
        const book = await db.query('SELECT 1 FROM textbooks WHERE id = $1', [bookId]);
        if (!book.rowCount) return null;
      }
      const firsts = (
        await db.query<{ date: string; chapter: boolean }>(
          `SELECT min(l.study_date) AS date, (c.parent_id IS NULL) AS chapter
           FROM study_log_contents f
           JOIN study_logs l ON l.id = f.study_log_id
           JOIN textbook_contents c ON c.id = f.content_id
           WHERE l.status = 'done' AND l.study_date <= $1::date
             AND ($2::bigint IS NULL OR c.textbook_id = $2)
           GROUP BY f.content_id, c.parent_id`,
          [to, bookId],
        )
      ).rows;
      const totals = firstRow(
        (
          await db.query<{ chapters: number; sections: number }>(
            `SELECT count(*) FILTER (WHERE parent_id IS NULL)::int AS chapters,
             count(*) FILTER (WHERE parent_id IS NOT NULL)::int AS sections
           FROM textbook_contents WHERE ($1::bigint IS NULL OR textbook_id = $1)`,
            [bookId],
          )
        ).rows,
      );
      return { firsts, totals };
    });
    if (!result) return void res.status(404).json({ error: 'Textbook not found' });
    const first = result.firsts.reduce<string | undefined>(
      (min, row) => (min === undefined || row.date < min ? row.date : min),
      undefined,
    );
    const from = periodStart(period, to, first);
    const daily = finishedPerDay(result.firsts, from, to);
    const sum = (key: 'chapters' | 'sections') => daily.reduce((total, day) => total + day[key], 0);
    res.json({
      period,
      textbookId: bookId,
      from,
      to,
      totalChapters: result.totals.chapters,
      totalSections: result.totals.sections,
      chapters: sum('chapters'),
      sections: sum('sections'),
      todayChapters: daily.at(-1)?.chapters ?? 0,
      todaySections: daily.at(-1)?.sections ?? 0,
      cumulativeChapters: result.firsts.filter((row) => row.chapter).length,
      cumulativeSections: result.firsts.filter((row) => !row.chapter).length,
      days: daily.length,
      daily,
      weekly: bucketFinished(daily, weekStart).map(({ key, ...counts }) => ({
        weekStart: key,
        ...counts,
      })),
      monthly: bucketFinished(daily, (date) => date.slice(0, 7)).map(({ key, ...counts }) => ({
        month: key,
        ...counts,
      })),
    });
  });

  // Entries finished per day from ?from to ?to (#481), all textbooks; by default the heatmap's
  // weeks up to today. An entry is on the date of its first done log, as in finished-contents.
  router.get('/finished-days', async (req, res) => {
    const query = patternQuery.parse(req.query);
    const todayDate = today();
    const to = query.to ?? todayDate;
    const from = query.from ?? heatmapStart(to);
    if (toDate(to).getTime() - toDate(from).getTime() >= maxSeriesDays * 86_400_000)
      return void res.status(400).json({ error: 'The period must be within 10 years' });
    const { rows } = await pool.query<{ date: string; chapter: boolean }>(
      `SELECT date, chapter FROM (
         SELECT min(l.study_date) AS date, (c.parent_id IS NULL) AS chapter
         FROM study_log_contents f
         JOIN study_logs l ON l.id = f.study_log_id
         JOIN textbook_contents c ON c.id = f.content_id
         WHERE l.status = 'done' AND l.study_date <= $1::date
         GROUP BY f.content_id, c.parent_id) firsts
       WHERE date BETWEEN $2::date AND $3::date`,
      [todayDate, from, to],
    );
    res.json({ from, to, daily: finishedPerDay(rows, from, to) });
  });

  // How well reviews were kept (#46, docs/decisions/review-rules.md section 5): /api/stats/reviews?period=
  // A round belongs to the period of its original due date, so moving it changes nothing here. A
  // round due today is not late yet. "All" has no first date to cut at: it counts every round.
  router.get('/reviews', async (req, res) => {
    const { period } = statsPeriodQuery.parse(req.query);
    const to = today();
    const from = period === 'all' ? null : periodStart(period, to);
    const { rows } = await pool.query<{
      first: string | null;
      scheduled: number;
      completed: number;
      delayed: number;
    }>(
      `SELECT min(original_due_date) AS first,
         count(*)::int AS scheduled,
         count(completed_on)::int AS completed,
         count(*) FILTER (WHERE completed_on > original_due_date
           OR (completed_on IS NULL AND original_due_date < $1))::int AS delayed
       FROM reviews
       WHERE original_due_date <= $1 AND ($2::date IS NULL OR original_due_date >= $2::date)`,
      [to, from],
    );
    const { first, scheduled, completed, delayed } = firstRow(rows);
    res.json({
      period,
      from: from ?? first ?? to,
      to,
      scheduled,
      completed,
      delayed,
      completionRate: completionRate(completed, scheduled),
    });
  });

  // Chapters done per textbook, and how schedules were kept (#51, docs/decisions/schedule-rules.md
  // section 7): /api/stats/textbooks?textbookId=. A chapter is done by a done log on it or anywhere under
  // it, dated today at the latest, as the other statistics count. A day counts once its first planned date has passed, or once it is done on that date; one
  // still open today is not late yet. Moves do not change that date, so this writes nothing.
  router.get('/textbooks', async (req, res) => {
    const { textbookId } = textbookQuery.parse(req.query);
    const id = textbookId ?? null;
    const day = today();
    const found = await inSnapshot(pool, async (db) => {
      const { rows: textbooks } = await db.query(
        `WITH RECURSIVE tree AS (
         SELECT textbook_id, id, id AS chapter_id FROM textbook_contents WHERE parent_id IS NULL
         UNION ALL
         SELECT c.textbook_id, c.id, t.chapter_id
         FROM textbook_contents c JOIN tree t ON c.parent_id = t.id
       )
       SELECT b.id, b.title,
         (SELECT count(*)::int FROM textbook_contents c
          WHERE c.textbook_id = b.id AND c.parent_id IS NULL) AS "totalChapters",
         (SELECT count(DISTINCT t.chapter_id)::int FROM tree t
          JOIN study_logs l ON l.textbook_id = t.textbook_id AND l.content_id = t.id
          WHERE t.textbook_id = b.id AND l.status = 'done' AND l.study_date <= $2::date)
           AS "completedChapters",
         (SELECT count(*)::int FROM textbook_contents c
          WHERE c.textbook_id = b.id AND c.parent_id IS NOT NULL) AS "totalSections",
         (SELECT count(DISTINCT f.content_id)::int FROM study_log_contents f
          JOIN study_logs l ON l.id = f.study_log_id
          JOIN textbook_contents c ON c.id = f.content_id
          WHERE c.textbook_id = b.id AND c.parent_id IS NOT NULL
            AND l.status = 'done' AND l.study_date <= $2::date) AS "completedSections"
       FROM textbooks b WHERE ($1::bigint IS NULL OR b.id = $1)
       ORDER BY b.title, b.id`,
        [id, day],
      );
      if (id !== null && textbooks.length === 0) return null;
      const { rows } = await db.query<{
        plannedMinutes: number;
        achievedMinutes: number;
        dueDays: number;
        onTimeDays: number;
      }>(
        `SELECT COALESCE(sum(i.target_minutes), 0)::int AS "plannedMinutes",
         COALESCE(sum(i.target_minutes) FILTER (WHERE i.completed_on IS NOT NULL), 0)::int
           AS "achievedMinutes",
         count(*)::int AS "dueDays",
         count(*) FILTER (WHERE i.completed_on <= i.original_date)::int AS "onTimeDays"
       FROM schedule_items i JOIN schedules s ON s.id = i.schedule_id
       WHERE ($1::bigint IS NULL OR s.textbook_id = $1)
         AND (i.original_date < $2::date
           OR (i.original_date = $2::date AND i.completed_on IS NOT NULL))`,
        [id, day],
      );
      return { textbooks, rows };
    });
    if (!found) return void res.status(404).json({ error: 'Textbook not found' });
    const { textbooks, rows } = found;
    const { plannedMinutes, achievedMinutes, dueDays, onTimeDays } = firstRow(rows);
    res.json({
      textbooks,
      schedule: {
        plannedMinutes,
        achievedMinutes,
        achievementRate: percentDown(achievedMinutes, plannedMinutes),
        dueDays,
        onTimeDays,
        adherenceRate: percentDown(onTimeDays, dueDays),
      },
    });
  });

  // The study pattern from ?from to ?to (#20); by default the last 3 months up to today.
  router.get('/patterns', async (req, res) => {
    const query = patternQuery.parse(req.query);
    const to = query.to ?? today();
    const from = query.from ?? periodStart('3months', to);
    if (toDate(to).getTime() - toDate(from).getTime() >= maxSeriesDays * 86_400_000)
      return void res.status(400).json({ error: 'The period must be within 10 years' });
    const { rows } = await pool.query<{
      studyDate: string;
      startTime: string;
      durationMinutes: number;
    }>(
      `SELECT study_date AS "studyDate", to_char(start_time, 'HH24:MI') AS "startTime",
         duration_minutes AS "durationMinutes"
       FROM study_logs WHERE status <> 'planned' AND study_date BETWEEN $1 AND $2`,
      [from, to],
    );
    res.json({ from, to, ...studyPattern(rows) });
  });

  return router;
}
