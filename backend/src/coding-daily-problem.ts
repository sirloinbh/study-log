import type { Pool } from 'pg';

import { loadItems } from './coding-goals/queries.js';
import { type CodingSite, defaultUrl } from './coding-problems.js';

// The algorithm problem of the day for the coding coach in shared-ai (#851). The rule is fixed, so the
// same day always gives the same problem until its state changes:
// 1. a problem whose own target date has come and that is not solved, the earliest date first;
// 2. else one step along the goal lists per working day, from there the next problem that is not solved.
// The step does not depend on what was solved, so an unsolved problem does not come back every day.

type Db = Pick<Pool, 'query'>;

type Pickable = { targetDate: string | null; solvedDate: string | null };

const dayMs = 86_400_000;
// A Monday: the working day on which the first problem of the lists is due.
const firstMonday = Date.parse('2026-12-28T00:00:00Z');

// Monday to Friday count; a weekend day belongs to the Friday before it.
export function workingDay(date: string) {
  const days = Math.floor((Date.parse(`${date}T00:00:00Z`) - firstMonday) / dayMs);
  const weeks = Math.floor(days / 7);
  return weeks * 5 + Math.min(days - weeks * 7, 4);
}

export function pickProblem<T extends Pickable>(items: T[], date: string): T | undefined {
  const due = items
    .filter((i) => !i.solvedDate && i.targetDate !== null && i.targetDate <= date)
    .sort((a, b) => a.targetDate!.localeCompare(b.targetDate!));
  if (due[0]) return due[0];
  const count = items.length;
  if (count === 0) return undefined;
  const start = ((workingDay(date) % count) + count) % count;
  return [...items.slice(start), ...items.slice(0, start)].find((i) => !i.solvedDate);
}

const maxCode = 8000;

// The newest recorded attempt of any problem, with its notes and the start of its code.
async function latestAttempt(db: Db) {
  const { rows } = await db.query(
    `SELECT p.site, p.problem_key AS number, p.title, to_char(a.attempt_date, 'YYYY-MM-DD') AS date,
            a.result, a.language, a.notes, left(a.code, $1) AS code
     FROM coding_attempts a JOIN coding_problems p ON p.id = a.problem_id
     ORDER BY a.attempt_date DESC, a.id DESC LIMIT 1`,
    [maxCode],
  );
  return (rows[0] as Record<string, unknown> | undefined) ?? null;
}

export async function problemOfTheDay(db: Db, date: string) {
  const item = pickProblem(await loadItems(db), date);
  return {
    problem: item
      ? {
          site: item.site,
          number: item.problemKey,
          title: item.title,
          url: defaultUrl(item.site as CodingSite, item.problemKey),
          level: item.level,
          stage: item.group,
          topic: item.topic,
          targetDate: item.targetDate,
          attempts: item.attemptCount,
        }
      : null,
    latestAttempt: await latestAttempt(db),
  };
}
