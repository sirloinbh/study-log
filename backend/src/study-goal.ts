import { Router } from 'express';
import type { Pool } from 'pg';

import { datePlusDays } from './dates.js';
import { firstRow } from './rows.js';
import { inSnapshot } from './sql.js';
import { counted } from './stats.js';

// One fixed goal for every day (#479): 2 hours, with no weekday, weekend or holiday difference.
export const dailyGoalMinutes = 120;

// /api/stats/goal (#361, #479): today's goal, the minutes studied today, the achievement rate, and
// the streak of study days and the best streak so far (#591). A study day is a day with a log that is not planned, the same rule as
// the dashboard's study days. The streak ends on today, or on yesterday while today has no study
// yet, so it only breaks when a whole day passes without any. The old weekly_goals table is dropped by
// migration 040.
export function studyGoalRoutes(pool: Pool, today: () => string) {
  const router = Router();

  router.get('/', async (_req, res) => {
    const to = today();
    const result = await inSnapshot(pool, async (db) => {
      const studied = await db.query<{ minutes: number }>(
        `SELECT COALESCE(sum(duration_minutes), 0)::int AS minutes FROM study_logs
         WHERE ${counted} AND study_date = $2`,
        [to, to],
      );
      // The newest run of consecutive study days, found as dates minus their row number.
      const run = await db.query<{ lastDay: string; days: number }>(
        `WITH days AS (
           SELECT DISTINCT study_date AS day FROM study_logs WHERE ${counted}
         ), runs AS (
           SELECT day, day - (row_number() OVER (ORDER BY day))::int AS grp FROM days
         )
         SELECT to_char(max(day), 'YYYY-MM-DD') AS "lastDay", count(*)::int AS days
         FROM runs GROUP BY grp ORDER BY max(day) DESC LIMIT 1`,
        [to],
      );
      // The longest run of consecutive study days ever.
      const best = await db.query<{ days: number }>(
        `WITH days AS (
           SELECT DISTINCT study_date AS day FROM study_logs WHERE ${counted}
         ), runs AS (
           SELECT day - (row_number() OVER (ORDER BY day))::int AS grp FROM days
         )
         SELECT COALESCE(max(n), 0)::int AS days FROM (SELECT count(*) AS n FROM runs GROUP BY grp) r`,
        [to],
      );
      const today_ = await db.query(
        "SELECT 1 FROM study_logs WHERE status <> 'planned' AND study_date = $1 LIMIT 1",
        [to],
      );
      return {
        studied: firstRow(studied.rows).minutes,
        run: run.rows[0],
        best: firstRow(best.rows).days,
        studiedToday: !!today_.rowCount,
      };
    });
    const { studied, run, best, studiedToday } = result;
    const live = run && (run.lastDay === to || run.lastDay === datePlusDays(to, -1));
    res.json({
      date: to,
      goalMinutes: dailyGoalMinutes,
      studiedMinutes: studied,
      achievementRate: Math.round((studied * 100) / dailyGoalMinutes),
      streakDays: live ? run.days : 0,
      bestStreakDays: best,
      studiedToday,
    });
  });

  return router;
}
