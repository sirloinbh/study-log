import { z } from 'zod/v4';

import { studyStatuses, studyTypes } from './study-logs.js';

// What the study log routes send (the operation table in openapi.ts describes them, and the API tests check them).
const date = z.iso.date();

export const studyLogSchema = z.object({
  id: z.int(),
  studyDate: date,
  startTime: z.string().describe('HH:MM'),
  endTime: z.string().describe('HH:MM'),
  durationMinutes: z.int(),
  memo: z.string(),
  status: z.enum(studyStatuses),
  textbookId: z.int().nullable(),
  textbookTitle: z.string().nullable(),
  contentId: z.int().nullable(),
  contentNumber: z.string().nullable(),
  contentTitle: z.string().nullable(),
  understanding: z.int().nullable(),
  goalAchieved: z.boolean().nullable(),
  studyType: z.enum(studyTypes),
  finishedContentIds: z.array(z.int()),
  version: z.string().describe('Changes with every write; send it back on PUT'),
});

export const studyLogResponse = z.object({ studyLog: studyLogSchema });
export const studyLogListResponse = z.object({ studyLogs: z.array(studyLogSchema) });

export const calendarMonthResponse = z.object({
  month: z.string().describe('YYYY-MM'),
  days: z.array(z.object({ date, minutes: z.int(), logs: z.int() })),
});
