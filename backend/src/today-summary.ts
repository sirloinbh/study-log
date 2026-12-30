import { counted } from './stats.js';
import type { Db } from './study-logs.js';

// The `today_summary` tool (project-standards#1312, docs/ai-tools.md): one day's figures for the home screen.
// It returns counts and totals only, never a name, title or note a person wrote. Sessions count by the shared rule, as in
// the goal card and the streak: every status but planned (#783).
export type TodayFigures = { sessions: number; minutes: number };

const hours = (minutes: number) =>
  `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;

export function formatTodaySummary(date: string, f: TodayFigures) {
  const empty = f.sessions === 0;
  return {
    date,
    headline: empty
      ? 'Nothing recorded today'
      : `${f.sessions} study session${f.sessions === 1 ? '' : 's'} recorded`,
    items: empty ? [] : [{ label: 'Studied', value: hours(f.minutes) }],
    empty,
    path: '/',
  };
}

export async function todaySummary(db: Db, date: string) {
  const row = (
    await db.query(
      `SELECT COUNT(*)::int AS sessions, COALESCE(SUM(duration_minutes), 0)::int AS minutes
       FROM study_logs WHERE ${counted} AND study_date = $1`,
      [date],
    )
  ).rows[0];
  return formatTodaySummary(date, { sessions: row.sessions, minutes: row.minutes });
}
