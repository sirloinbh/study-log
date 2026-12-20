import { z } from 'zod/v4';

import { statPeriods } from './stats.js';

// What the health, me, stats and export routes send (#671). `src/openapi.ts` names them in each route's `response`, and the
// route's API test checks a real answer with `expectResponse`, so the published document cannot drift from the API.
const count = z.number().int();
const date = z.string();
// A whole percent, or null when there is nothing to measure.
const percent = z.number().int().nullable();

export const healthResponse = z.object({
  ok: z.literal(true),
  service: z.string(),
  today: date,
  commit: z.string().nullable(),
});

// The signed-in user from the session cookie (`@sirloinbh/auth-client`).
export const meResponse = z.object({
  user: z.object({
    id: z.string(),
    email: z.string().nullable(),
    name: z.string().nullable(),
    image: z.string().nullable(),
    role: z.enum(['owner', 'user']),
    plan: z.string(),
    timeZone: z.string(),
    locale: z.string(),
    consentVersion: z.string().nullable(),
  }),
});

// What the account center counts for the signed-in user (#1600): numbers and times, never a row.
export const meSummaryResponse = z.object({
  app: z.string(),
  generatedAt: z.string(),
  total: z.number().int(),
  lastActivityAt: z.string().nullable(),
  tables: z.array(
    z.object({
      table: z.string(),
      count: z.number().int(),
      lastActivityAt: z.string().nullable(),
    }),
  ),
});

export const goalResponse = z.object({
  date,
  goalMinutes: count,
  studiedMinutes: count,
  achievementRate: count,
  streakDays: count,
  bestStreakDays: count,
  studiedToday: z.boolean(),
});

const finished = { chapters: count, sections: count };

export const finishedContentsResponse = z.object({
  period: z.enum(statPeriods),
  textbookId: count.nullable(),
  from: date,
  to: date,
  totalChapters: count,
  totalSections: count,
  ...finished,
  todayChapters: count,
  todaySections: count,
  cumulativeChapters: count,
  cumulativeSections: count,
  days: count,
  daily: z.array(z.object({ date, ...finished })),
  weekly: z.array(z.object({ weekStart: date, ...finished })),
  monthly: z.array(z.object({ month: z.string(), ...finished })),
});

export const finishedDaysResponse = z.object({
  from: date,
  to: date,
  daily: z.array(z.object({ date, ...finished })),
});

export const reviewStatsResponse = z.object({
  period: z.enum(statPeriods),
  from: date,
  to: date,
  scheduled: count,
  completed: count,
  delayed: count,
  completionRate: percent,
});

export const textbookStatsResponse = z.object({
  textbooks: z.array(
    z.object({
      id: count,
      title: z.string(),
      totalChapters: count,
      completedChapters: count,
      totalSections: count,
      completedSections: count,
    }),
  ),
  schedule: z.object({
    plannedMinutes: count,
    achievedMinutes: count,
    achievementRate: percent,
    dueDays: count,
    onTimeDays: count,
    adherenceRate: percent,
  }),
});

export const patternsResponse = z.object({
  from: date,
  to: date,
  totalMinutes: count,
  byHour: z.array(count).length(24),
  byWeekday: z.array(count).length(7),
  topHour: count.nullable(),
  topWeekday: count.nullable(),
});
