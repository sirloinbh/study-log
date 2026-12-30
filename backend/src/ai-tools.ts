// The AI tools of Study Log (project-standards#711, ADR-0017). shared-ai lists and calls them over /internal/tools;
// standard/tools.ts checks the signed call, the scope, and writes the audit row.
import { z } from 'zod/v4';

import { problemOfTheDay } from './coding-daily-problem.js';
import { calendarDate } from './dates.js';
import { scheduleItems, scheduleRange } from './schedule-items.js';
import { HttpError, serviceDate } from './standard/http.js';
import { defineTool } from './standard/tools.js';
import { type Db, listStudyLogs } from './study-logs.js';
import { todaySummary } from './today-summary.js';

const day = calendarDate(z.string(), 'Use the YYYY-MM-DD format');

// An AI answer is appended after a blank line and never replaces what is there (#551).
export const memoLimit = 50000;
export const attemptNoteLimit = 2000;

const appendText = (max: number) =>
  z
    .string({ error: 'The text format is invalid' })
    .trim()
    .min(1, 'The text must not be empty')
    .max(max, `The text must be at most ${max} characters`);

const appendMemoInput = z.object({
  studyLogId: z.int().min(1),
  text: appendText(memoLimit),
});

const appendCodingMemoInput = z.object({
  problemId: z.int().min(1),
  text: appendText(memoLimit),
});

const appendAttemptNoteInput = z.object({
  attemptId: z.int().min(1),
  text: appendText(attemptNoteLimit),
});

// One UPDATE: it locks the row, so two appends cannot both pass the limit check. Table and column come from the
// two callers below, never from input.
async function append(
  db: Db,
  p: {
    table: string;
    column: string;
    limit: number;
    id: number;
    add: string;
    label: string;
    // The table keeps an updated_at that a change moves.
    touch?: boolean;
  },
) {
  const joined = `CASE WHEN ${p.column} = '' THEN $2 ELSE ${p.column} || E'\\n\\n' || $2 END`;
  const { rows } = await db.query<{ id: number; length: number }>(
    `UPDATE ${p.table} SET ${p.column} = ${joined}${p.touch ? ', updated_at = now()' : ''} WHERE id = $1 AND length(${joined}) <= $3 RETURNING id, length(${p.column}) AS length`,
    [p.id, p.add, p.limit],
  );
  if (rows[0])
    return { id: Number(rows[0].id), length: Number(rows[0].length), added: p.add.length };
  const found = await db.query(`SELECT 1 FROM ${p.table} WHERE id = $1`, [p.id]);
  if (!found.rowCount) throw new HttpError(404, `The ${p.label} was not found`);
  throw new HttpError(400, `The ${p.label} would pass ${p.limit} characters; nothing was saved`);
}

// A tool never returns the whole history: at most 100 logs per call, newest first.
const listInput = z.object({
  from: day.optional(),
  to: day.optional(),
  textbookId: z.int().min(1).optional(),
  limit: z.int().min(1).max(100).default(20),
});

// The read tools that find the ids the append tools need (#687). At most 50 rows, newest first.
const findProblemsInput = z.object({
  site: z.enum(['baekjoon', 'leetcode', 'other']).optional(),
  number: z.string().trim().min(1).max(100).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  limit: z.int().min(1).max(50).default(10),
});

const findAttemptsInput = z.object({
  textbook: z.string().trim().min(1).max(200).optional(),
  exerciseNumber: z.string().trim().min(1).max(20).optional(),
  limit: z.int().min(1).max(50).default(10),
});

// Escapes LIKE wildcards so a title such as "100%" matches itself.
const like = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

export const tools = [
  defineTool({
    name: 'today_summary',
    description:
      "Today's figures of this app for the home screen: a headline, up to 4 label/value pairs, whether anything was recorded, and the app path to open. Counts only; no names, titles or notes.",
    input: z.object({ date: z.iso.date().optional() }),
    access: 'read',
    action: 'read',
    entity: 'summary',
    run: async ({ date }, { db }: { db: Db }) => ({
      result: await todaySummary(db, date ?? serviceDate()),
    }),
  }),
  defineTool({
    name: 'schedule_items',
    description:
      'Planned study between two Asia/Seoul dates (YYYY-MM-DD, at most 62 days), in date order: schedule days and review rounds, done or not. Titles are schedule, textbook and chapter names; no notes.',
    input: scheduleRange,
    access: 'read',
    action: 'read',
    entity: 'schedule',
    run: async (range, { db }: { db: Db }) => ({
      result: await scheduleItems(db, range, serviceDate()),
    }),
  }),
  defineTool({
    name: 'list_study_logs',
    description:
      'List the study logs (at most 100, default 20), newest first, with textbook, chapter, minutes, status, understanding and memo. Optionally only a date range (YYYY-MM-DD) or one textbook.',
    input: listInput,
    access: 'read',
    action: 'read',
    entity: 'study_log',
    run: async (input, { db }: { db: Db }) => ({
      result: await listStudyLogs(db, { ...input, date: undefined, q: undefined }),
    }),
  }),
  defineTool({
    name: 'find_coding_problems',
    description:
      'Find algorithm problems on the Algorithms page, newest first (at most 50, default 10). Filter by site (baekjoon, leetcode, other), by the problem number or key (exact, for example 1000 on Baekjoon), and by part of the title. Returns the problem id, site, number, title and memo. Use it to get the problem id for append_coding_problem_memo.',
    input: findProblemsInput,
    access: 'read',
    action: 'read',
    entity: 'coding_problem',
    run: async (input, { db }: { db: Db }) => {
      const { rows } = await db.query(
        `SELECT id, site, problem_key AS number, title, memo FROM coding_problems
         WHERE ($1::text IS NULL OR site = $1) AND ($2::text IS NULL OR problem_key = $2)
           AND ($3::text IS NULL OR title ILIKE $3)
         ORDER BY updated_at DESC, id DESC LIMIT $4`,
        [
          input.site ?? null,
          input.number ?? null,
          input.title ? like(input.title) : null,
          input.limit,
        ],
      );
      return {
        result: rows.map((row) => ({ ...row, id: Number(row.id) })),
      };
    },
  }),
  defineTool({
    name: 'problem_of_the_day',
    description:
      'The algorithm problem to solve on a day (YYYY-MM-DD, default today) by a fixed rule: a problem whose target date has come first, else the next unsolved one of the goal lists. Returns the problem (site, number, title, link, level, stage, topic, number of attempts), or null when nothing is left, and the newest recorded attempt of any problem with its notes and code.',
    input: z.object({ date: day.optional() }),
    access: 'read',
    action: 'read',
    entity: 'coding_problem',
    run: async ({ date }, { db }: { db: Db }) => ({
      result: await problemOfTheDay(db, date ?? serviceDate()),
    }),
  }),
  defineTool({
    name: 'find_exercise_attempts',
    description:
      'Find recorded attempts at textbook exercises, newest first (at most 50, default 10). Filter by part of the textbook title and by the exercise number as typed in the app. Returns the attempt id, textbook, chapter, exercise number, date, result and note. Use it to get the attempt id for append_exercise_attempt_note.',
    input: findAttemptsInput,
    access: 'read',
    action: 'read',
    entity: 'exercise_attempt',
    run: async (input, { db }: { db: Db }) => {
      const { rows } = await db.query(
        `SELECT a.id, t.title AS textbook, c.title AS chapter, e.number AS "exerciseNumber",
                to_char(a.attempt_date, 'YYYY-MM-DD') AS date, a.result, a.note
         FROM exercise_attempts a
         JOIN exercises e ON e.id = a.exercise_id
         JOIN textbooks t ON t.id = e.textbook_id
         JOIN textbook_contents c ON c.id = e.content_id
         WHERE ($1::text IS NULL OR t.title ILIKE $1) AND ($2::text IS NULL OR e.number = $2)
         ORDER BY a.attempt_date DESC, a.id DESC LIMIT $3`,
        [input.textbook ? like(input.textbook) : null, input.exerciseNumber ?? null, input.limit],
      );
      return { result: rows.map((row) => ({ ...row, id: Number(row.id) })) };
    },
  }),
  defineTool({
    name: 'append_study_log_memo',
    description:
      'Append text (an explanation or answer worth keeping) to the end of one study log memo, after a blank line. It never overwrites the memo, and it is refused if the memo would pass 50,000 characters. Find the study log id with list_study_logs first. Ask the user before saving.',
    input: appendMemoInput,
    access: 'write',
    action: 'update',
    entity: 'study_log',
    run: async ({ studyLogId, text }, { db }: { db: Db }) => {
      const done = await append(db, {
        table: 'study_logs',
        column: 'memo',
        limit: memoLimit,
        id: studyLogId,
        add: text,
        label: 'study log',
        touch: true,
      });
      const summary = { addedCharacters: done.added, memoLength: done.length };
      return { result: { studyLogId: done.id, ...summary }, entityId: done.id, after: summary };
    },
  }),
  defineTool({
    name: 'append_exercise_attempt_note',
    description:
      'Append text (a hint, reasoning or worked solution) to the end of the note of one textbook exercise attempt, after a blank line. It never overwrites the note, and it is refused if the note would pass 2,000 characters. Find the attempt id with find_exercise_attempts first. Ask the user before saving.',
    input: appendAttemptNoteInput,
    access: 'write',
    action: 'update',
    entity: 'exercise_attempt',
    run: async ({ attemptId, text }, { db }: { db: Db }) => {
      const done = await append(db, {
        table: 'exercise_attempts',
        column: 'note',
        limit: attemptNoteLimit,
        id: attemptId,
        add: text,
        label: 'exercise attempt',
      });
      const summary = { addedCharacters: done.added, noteLength: done.length };
      return { result: { attemptId: done.id, ...summary }, entityId: done.id, after: summary };
    },
  }),
  defineTool({
    name: 'append_coding_problem_memo',
    description:
      'Append text (an explanation, approach or worked solution, in Markdown) to the end of the memo of one algorithm problem, after a blank line. It never overwrites the memo, and it is refused if the memo would pass 50,000 characters. Find the problem id with find_coding_problems first (for example site baekjoon, number 1000). Ask the user before saving.',
    input: appendCodingMemoInput,
    access: 'write',
    action: 'update',
    entity: 'coding_problem',
    run: async ({ problemId, text }, { db }: { db: Db }) => {
      const done = await append(db, {
        table: 'coding_problems',
        column: 'memo',
        limit: memoLimit,
        id: problemId,
        add: text,
        label: 'algorithm problem',
        touch: true,
      });
      const summary = { addedCharacters: done.added, memoLength: done.length };
      return { result: { problemId: done.id, ...summary }, entityId: done.id, after: summary };
    },
  }),
];
