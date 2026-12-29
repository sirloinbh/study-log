// The API's operation table. The document is built by the managed standard/openapi.ts from Zod schemas
// (z.toJSONSchema). `npm run openapi -w backend` writes docs/openapi.json; a test fails when it is out of date or
// when the table and the registered routes differ.
import { z } from 'zod/v4';

import { calendarQuery } from './calendar.js';
import {
  calendarSyncConnectResponse,
  calendarSyncStartedResponse,
  calendarSyncStatusResponse,
} from './calendar-sync-responses.js';
import {
  attemptInput as codingAttemptInput,
  attemptUpdateInput as codingAttemptUpdateInput,
  problemInput,
  problemListQuery,
  problemMemoInput,
  problemUpdateInput,
} from './coding-problems.js';
import {
  codingAttemptOne,
  codingGoalDetail,
  codingGoalImportResult,
  codingGoalInspect,
  codingGoalOverview,
  codingGoalSummaryImported,
  codingGoalToday,
  codingImportCounts,
  codingProblemCreated,
  codingProblemDetail,
  codingProblemList,
  codingProblemOne,
  codingSummary,
  codingTable,
  solvedAcProblem,
} from './coding-responses.js';
import { contentSearchQuery, contentSearchResponse } from './content-search.js';
import { attemptInput } from './exercise-attempts.js';
import { feedbackInput } from './exercise-feedback-routes.js';
import {
  exerciseAnswerBody,
  exerciseAnswerSaved,
  exerciseAttemptList,
  exerciseAttemptOne,
  exerciseFeedbackSaved,
  exerciseFileList,
  exerciseFileOne,
  exerciseOne,
  exerciseTranslation,
  exerciseTranslationSaved,
} from './exercise-responses.js';
import {
  answerInput,
  answersInput,
  exerciseBulkInput,
  exerciseInput,
  importantInput,
  textbookListQuery,
} from './exercises/index.js';
import { exportQuery } from './export.js';
import { exportFileSchema } from './export-all.js';
import { glossaryInput, glossaryListQuery } from './glossary.js';
import {
  glossaryEntryResponse,
  glossaryListResponse,
  glossaryOptionsResponse,
} from './glossary-responses.js';
import {
  finishedContentsResponse,
  finishedDaysResponse,
  goalResponse,
  healthResponse,
  meResponse,
  meSummaryResponse,
  patternsResponse,
  reviewStatsResponse,
  textbookStatsResponse,
} from './responses-stats.js';
import {
  answersSavedResponse,
  contentResponse,
  contentTreeResponse,
  exerciseListResponse,
  exerciseResponse,
  extractionResponse,
  keySentencesResponse,
  textbookDraftResponse,
  textbookListResponse,
  textbookResponse,
} from './responses-textbooks.js';
import {
  retrospectiveDraftResponse,
  retrospectiveListResponse,
  retrospectivePeriodResponse,
  retrospectiveResponse,
} from './retrospective-responses.js';
import {
  bodyInput as retrospectiveInput,
  listQuery as retrospectiveListQuery,
  periodQuery,
  retrospectiveKinds,
} from './retrospectives.js';
import {
  reviewCompleteResponse,
  reviewCountResponse,
  reviewListResponse,
  reviewMovedResponse,
} from './review-responses.js';
import { dueDateInput } from './reviews.js';
import { scheduleDetailResponse, scheduleListResponse } from './schedule-responses.js';
import { moveInput, scheduleCreateInput, scheduleUpdateInput } from './schedules/index.js';
import { levelOperations } from './standard/level.js';
import { buildOpenApi, type Operation } from './standard/openapi.js';
import { finishedContentsQuery, patternQuery, statsPeriodQuery, textbookQuery } from './stats.js';
import {
  calendarMonthResponse,
  studyLogListResponse,
  studyLogResponse,
} from './study-log-responses.js';
import { studyLogInput, studyLogListQuery, studyLogUpdateInput } from './study-logs.js';
import {
  contentBulkInput,
  contentCreateInput,
  contentOrderInput,
  contentUpdateInput,
} from './textbook-contents.js';
import { textbookLinkInput } from './textbook-link.js';
import { textbookInput } from './textbooks.js';

// The retrospective period is a kind and a start date; every other path parameter is an id.
const retrospectiveParams = { kind: z.enum(retrospectiveKinds), start: z.iso.date() };

const idempotencyKey = {
  description:
    'Optional UUID, one per user action. Sending the same request again with the same key returns the first answer and adds nothing; the same key with a different request is a 409.',
  schema: z.uuid(),
};

// Every registered route must appear here exactly once (checked when building).
// Every route that reads an id, a body or a query also answers 400 when validation fails.
// #1327: per-user settings (backend/src/standard/user-settings.ts).
const settingsInput = z.object({
  timeZone: z.string(),
  weightUnit: z.enum(['kg', 'lb']),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
const settingsResponse = z.object({ settings: settingsInput, saved: z.boolean() });

export const operations: Record<string, Operation> = {
  'GET /api/health': {
    summary: 'Check the server and database connection',
    response: ['Health', healthResponse],
    status: [200, 500],
    public: true,
  },
  'GET /api/me': {
    summary: 'Get the signed-in user',
    response: ['Me', meResponse],
    status: [200, 401, 503],
  },
  'GET /api/me/summary': {
    summary: 'Count the signed-in user’s records for the account center',
    response: ['MeSummary', meSummaryResponse],
    status: [200, 401, 503],
  },

  'GET /api/study-logs/calendar': {
    summary: 'Get minutes studied and log count for each day of a month',
    query: calendarQuery,
    response: ['CalendarMonth', calendarMonthResponse],
    status: [200, 400],
  },
  'GET /api/study-logs': {
    summary: 'List study logs for one day, or search the latest ones',
    query: studyLogListQuery,
    response: ['StudyLogList', studyLogListResponse],
    status: [200, 400],
  },
  'GET /api/study-logs/:id': {
    summary: 'Get one study log',
    status: [200, 400, 404],
    response: ['StudyLogResult', studyLogResponse],
  },
  'POST /api/study-logs': {
    summary:
      'Add a study log; the end time must differ from the start time and a contents entry needs a textbook',
    body: ['StudyLog', studyLogInput],
    headers: { 'Idempotency-Key': idempotencyKey },
    response: ['StudyLogResult', studyLogResponse],
    status: [201, 400, 409],
  },
  'PUT /api/study-logs/:id': {
    summary:
      'Replace a study log; the same cross-field rules as adding apply. With the version the log was read with, a log changed since then answers 409 and stays as it is',
    body: ['StudyLogUpdate', studyLogUpdateInput],
    response: ['StudyLogResult', studyLogResponse],
    status: [200, 400, 404, 409],
  },
  'DELETE /api/study-logs/:id': { summary: 'Delete a study log', status: [204, 400, 404] },

  'GET /api/reviews/today': {
    summary:
      'List open review rounds due today or earlier, with the exercises due for another try (exerciseReviews)',
    response: ['ReviewList', reviewListResponse],
    status: [200],
  },
  'GET /api/reviews/week': {
    summary: 'List open review rounds due by the end of this week',
    response: ['ReviewList', reviewListResponse],
    status: [200],
  },
  'GET /api/reviews/all': {
    summary: 'List all open review rounds',
    status: [200],
    response: ['ReviewList', reviewListResponse],
  },
  'GET /api/reviews/today/count': {
    summary: 'Count the review rounds due today, for the menu badge',
    response: ['ReviewCount', reviewCountResponse],
    status: [200],
  },
  'POST /api/reviews/:id/complete': {
    summary: 'Complete a review round and create the next one',
    response: ['ReviewCompleted', reviewCompleteResponse],
    status: [200, 400, 404, 409],
  },
  'POST /api/reviews/:id/snooze': {
    summary: 'Move an open review round to a later day',
    response: ['ReviewMoved', reviewMovedResponse],
    status: [200, 400, 404, 409],
  },
  'PUT /api/reviews/:id/due-date': {
    summary: 'Set the due date of an open review round',
    body: ['ReviewDueDate', dueDateInput],
    response: ['ReviewMoved', reviewMovedResponse],
    status: [200, 400, 404, 409],
  },

  'GET /api/stats/goal': {
    summary:
      'The fixed daily goal of 120 minutes, the minutes studied today, the achievement rate, the streak of study days and the best streak so far',
    response: ['Goal', goalResponse],
    status: [200],
  },

  'POST /api/retrospectives/:kind/:start/draft': {
    summary:
      'Ask Claude for a draft retrospective of the period from its study logs; nothing is saved',
    response: ['RetrospectiveDraft', retrospectiveDraftResponse],
    status: [200, 400, 409, 415, 422, 429, 502, 503],
  },

  'GET /api/calendar-sync/status': {
    summary: 'Get whether Google Calendar sync is set up and connected, and how the last sync went',
    response: ['CalendarSyncStatus', calendarSyncStatusResponse],
    status: [200],
  },
  'POST /api/calendar-sync/connect': {
    summary: 'Get the address of Google sign-in for connecting the Study log calendar',
    response: ['CalendarSyncConnect', calendarSyncConnectResponse],
    status: [200, 503],
  },
  'GET /api/calendar-sync/callback': {
    summary:
      'Where Google sends the browser back after sign-in: saves the access, then redirects to the settings page',
    status: [302, 503],
  },
  'POST /api/calendar-sync/sync': {
    summary:
      'Start a sync of schedule items and review due dates to the Study log calendar; GET /status tells when it ends',
    response: ['CalendarSyncStarted', calendarSyncStartedResponse],
    status: [202, 409, 503],
  },
  'DELETE /api/calendar-sync': {
    summary: 'Disconnect Google Calendar and revoke the access (the calendar stays in Google)',
    status: [204, 404],
  },

  'GET /api/search': {
    summary:
      'Search study logs, textbooks, contents, exercises, retrospectives, coding problems and schedules for every word of q (1-100 characters, ignoring case); at most 20 records, newest first; answers { results } of { title, href, kind, snippet }',
    query: contentSearchQuery,
    response: ['ContentSearch', contentSearchResponse],
    status: [200, 400],
  },

  'GET /api/export/study-logs.csv': {
    summary: 'Download study logs as CSV, with an optional date range',
    query: exportQuery,
    produces: 'text/csv',
    status: [200, 400],
  },
  'GET /api/export/exercises.md': {
    summary: 'Download exercises with their answers as Markdown, by the date they were added',
    query: exportQuery,
    produces: 'text/markdown',
    status: [200, 400],
  },
  'GET /api/export/retrospectives.md': {
    summary: 'Download retrospectives as Markdown, by the start of their period',
    query: exportQuery,
    produces: 'text/markdown',
    status: [200, 400],
  },

  'GET /api/export/all.json': {
    summary:
      'Download every study record as one JSON file (all tables, with a schema version), see docs/export-format.md',
    response: ['ExportFile', exportFileSchema],
    status: [200],
  },

  'GET /api/coding/solvedac/problems/:number': {
    summary: 'Look up a Baekjoon problem on solved.ac (title, tier, tags) to fill in the form',
    response: ['SolvedAcProblem', solvedAcProblem],
    status: [200, 400, 404, 503],
  },
  'POST /api/coding/solvedac/import': {
    summary:
      'Add the Baekjoon problems the configured solved.ac handle has solved; recorded ones are skipped',
    response: ['CodingImportCounts', codingImportCounts],
    status: [200, 503],
  },
  'POST /api/coding/leetcode/import': {
    summary:
      'Add the recent accepted LeetCode submissions of the configured user as solved problems; recorded ones are skipped',
    response: ['CodingImportCounts', codingImportCounts],
    status: [200, 503],
  },
  'GET /api/coding/problems': {
    summary: 'List coding problems with attempt counts; result and dates match the latest attempt',
    query: problemListQuery,
    response: ['CodingProblemList', codingProblemList],
    status: [200, 400],
  },
  'POST /api/coding/goals/inspect': {
    summary:
      'Read an uploaded .xlsx file (at most 2 MB) and list its sheets with headers, a preview and guessed columns; multipart/form-data with field file, header X-Requested-With: study-log',
    response: ['CodingGoalInspection', codingGoalInspect],
    status: [200, 400, 413],
  },
  'POST /api/coding/goals/summary': {
    summary:
      'Import the stage summary sheet as topic notes ("learn first"), one per stage and topic, updating notes that exist; multipart/form-data with fields file and sheet, header X-Requested-With: study-log',
    response: ['CodingGoalSummaryResult', codingGoalSummaryImported],
    status: [200, 400, 413],
  },
  'POST /api/coding/goals/import': {
    summary:
      'Import one sheet as a goal list, or with dryRun only show what would change; a list of the same name is updated, and on the first import only the sheet progress columns become attempts and a note cell becomes the problem memo; multipart/form-data with fields file, sheet, name, site, targetDate, mapping (JSON) and dryRun, header X-Requested-With: study-log',
    response: ['CodingGoalImportResult', codingGoalImportResult],
    status: [200, 201, 400, 413],
  },
  'GET /api/coding/goals': {
    summary:
      'List the goal lists with their progress (solved, late, due this week) and the next problems to solve',
    response: ['CodingGoalOverview', codingGoalOverview],
    status: [200],
  },
  'GET /api/coding/goals/today': {
    summary:
      'Per goal list, the problems due on a day (default today), the ones solved on it and the next ones in order',
    query: z.object({ date: z.string().optional() }),
    response: ['CodingGoalToday', codingGoalToday],
    status: [200, 400],
  },
  'GET /api/coding/goals/:id': {
    summary:
      'Get a goal list with its progress and its items in order, each with its state (solved, late or left), its attempts and the latest solved date',
    response: ['CodingGoalDetail', codingGoalDetail],
    status: [200, 400, 404],
  },
  'DELETE /api/coding/goals/:id': {
    summary: 'Delete a goal list and its items; the problem log stays',
    status: [204, 400, 404],
  },
  'GET /api/coding/table': {
    summary:
      'Get every goal list item and recorded problem once with tier, curriculum order, stage, topic, latest status and its day',
    response: ['CodingTable', codingTable],
    status: [200],
  },
  'GET /api/coding/summary': {
    summary: "Today's and this week's attempts, the practice streak and the language last used",
    response: ['CodingSummary', codingSummary],
    status: [200],
  },
  'GET /api/coding/problems/:id': {
    summary: 'Get a problem with its attempts',
    response: ['CodingProblemDetail', codingProblemDetail],
    status: [200, 400, 404],
  },
  'POST /api/coding/problems': {
    summary:
      'Add a problem (site and ID are unique), with a first attempt and optionally a study log',
    body: ['CodingProblem', problemInput],
    headers: { 'Idempotency-Key': idempotencyKey },
    response: ['CodingProblemCreated', codingProblemCreated],
    status: [201, 400, 409],
  },
  'PUT /api/coding/problems/:id/memo': {
    summary: 'Replace the memo of a problem (Markdown, up to 50000 characters)',
    body: ['CodingProblemMemo', problemMemoInput],
    response: ['CodingProblemSaved', codingProblemOne],
    status: [200, 400, 404],
  },
  'PUT /api/coding/problems/:id': {
    summary: 'Change the title and link of a problem',
    body: ['CodingProblemUpdate', problemUpdateInput],
    response: ['CodingProblemSaved', codingProblemOne],
    status: [200, 400, 404],
  },
  'DELETE /api/coding/problems/:id': {
    summary: 'Delete a problem and its attempts; study logs made from them stay',
    status: [204, 400, 404],
  },
  'POST /api/coding/problems/:id/attempts': {
    summary: 'Add an attempt',
    body: ['CodingAttempt', codingAttemptInput],
    response: ['CodingAttemptSaved', codingAttemptOne],
    status: [201, 400, 404],
  },
  'PUT /api/coding/attempts/:id': {
    summary: 'Replace an attempt; a left-out date keeps the stored date',
    body: ['CodingAttemptUpdate', codingAttemptUpdateInput],
    response: ['CodingAttemptSaved', codingAttemptOne],
    status: [200, 400, 404],
  },
  'DELETE /api/coding/attempts/:id': { summary: 'Delete an attempt', status: [204, 400, 404] },

  'GET /api/stats/finished-contents': {
    summary:
      'Get chapters and sections finished per day, week and month for a period or one textbook, each entry counted once',
    query: finishedContentsQuery,
    response: ['FinishedContents', finishedContentsResponse],
    status: [200, 400, 404],
  },
  'GET /api/stats/finished-days': {
    summary:
      'Get chapters and sections finished per day from a start to an end date, all textbooks; by default the last 53 weeks',
    query: patternQuery,
    response: ['FinishedDays', finishedDaysResponse],
    status: [200, 400],
  },
  'GET /api/stats/reviews': {
    summary: 'Get review completion statistics for a period',
    query: statsPeriodQuery,
    response: ['ReviewStats', reviewStatsResponse],
    status: [200, 400],
  },
  'GET /api/stats/textbooks': {
    summary: 'Get chapters done and schedule completion per textbook',
    query: textbookQuery,
    response: ['TextbookStats', textbookStatsResponse],
    status: [200, 400, 404],
  },
  'GET /api/stats/patterns': {
    summary: 'Get the study pattern by weekday and hour; the period is at most 10 years',
    query: patternQuery,
    response: ['Patterns', patternsResponse],
    status: [200, 400],
  },

  'GET /api/retrospectives/period': {
    summary: 'Get the week or month holding a date, its retrospective and a study summary',
    query: periodQuery,
    response: ['RetrospectivePeriod', retrospectivePeriodResponse],
    status: [200, 400],
  },
  'GET /api/retrospectives': {
    summary: 'List the latest retrospectives, newest period first',
    query: retrospectiveListQuery,
    response: ['RetrospectiveList', retrospectiveListResponse],
    status: [200, 400],
  },
  'PUT /api/retrospectives/:kind/:start': {
    params: retrospectiveParams,
    summary:
      'Write the retrospective of a week (starting Sunday) or month (starting the 1st), replacing the existing one',
    body: ['Retrospective', retrospectiveInput],
    response: ['RetrospectiveResult', retrospectiveResponse],
    status: [200, 400],
  },
  'DELETE /api/retrospectives/:kind/:start': {
    params: retrospectiveParams,
    summary: 'Delete the retrospective of a week or month',
    status: [204, 400, 404],
  },

  'GET /api/schedules': {
    summary: 'List study schedules with their progress',
    status: [200],
    response: ['ScheduleList', scheduleListResponse],
  },
  'GET /api/schedules/:id': {
    summary: 'Get one schedule with its items',
    status: [200, 400, 404],
    response: ['ScheduleDetail', scheduleDetailResponse],
  },
  'POST /api/schedules': {
    summary:
      'Create a schedule from a period and daily amounts, spreading chapters over the days; reads holidays',
    body: ['ScheduleCreate', scheduleCreateInput],
    headers: { 'Idempotency-Key': idempotencyKey },
    response: ['ScheduleDetail', scheduleDetailResponse],
    status: [201, 400, 409, 503],
  },
  'PUT /api/schedules/:id': {
    summary: 'Rename a schedule',
    body: ['ScheduleUpdate', scheduleUpdateInput],
    response: ['ScheduleDetail', scheduleDetailResponse],
    status: [200, 400, 404],
  },
  'DELETE /api/schedules/:id': { summary: 'Delete a schedule', status: [204, 400, 404] },
  'POST /api/schedules/:id/items/:itemId/complete': {
    summary: 'Mark a schedule item completed',
    response: ['ScheduleDetail', scheduleDetailResponse],
    status: [200, 400, 404, 409],
  },
  'POST /api/schedules/:id/items/:itemId/reopen': {
    summary: 'Mark a completed schedule item open again',
    response: ['ScheduleDetail', scheduleDetailResponse],
    status: [200, 400, 404, 409],
  },
  'PUT /api/schedules/:id/items/:itemId/date': {
    summary: 'Move a schedule item to a date, optionally with the later open items',
    body: ['ScheduleItemMove', moveInput],
    response: ['ScheduleDetail', scheduleDetailResponse],
    status: [200, 400, 404, 409],
  },

  'GET /api/settings': {
    summary:
      "Read the signed-in user's time zone, weight unit and currency (saved: false until they save)",
    response: ['Settings', settingsResponse],
    status: [200],
  },
  'PUT /api/settings': {
    summary: "Save the signed-in user's time zone, weight unit and currency",
    body: ['SettingsInput', settingsInput],
    response: ['Settings', settingsResponse],
    status: [200, 400],
  },

  'GET /api/glossary': {
    summary: 'Search glossary terms and textbook notes (every word of q, filters, sort)',
    query: glossaryListQuery,
    response: ['GlossaryList', glossaryListResponse],
    status: [200, 400],
  },
  'GET /api/glossary/options': {
    summary: 'List every glossary entry by title, for picking related entries',
    response: ['GlossaryOptions', glossaryOptionsResponse],
    status: [200],
  },
  'GET /api/glossary/:id': {
    summary: 'Get one glossary entry with its related entries',
    response: ['GlossaryItem', glossaryEntryResponse],
    status: [200, 400, 404],
  },
  'POST /api/glossary': {
    summary: 'Add a glossary term or textbook note',
    body: ['GlossaryEntry', glossaryInput],
    response: ['GlossaryItem', glossaryEntryResponse],
    status: [201, 400],
  },
  'PUT /api/glossary/:id': {
    summary: 'Replace a glossary entry and its related entries',
    body: ['GlossaryEntry', glossaryInput],
    response: ['GlossaryItem', glossaryEntryResponse],
    status: [200, 400, 404],
  },
  'DELETE /api/glossary/:id': {
    summary: 'Delete a glossary entry (its links go, related entries stay)',
    status: [204, 400, 404],
  },

  'GET /api/textbooks': {
    summary: 'List textbooks',
    response: ['TextbookList', textbookListResponse],
    status: [200],
  },
  'GET /api/textbooks/:id': {
    summary: 'Get one textbook',
    response: ['TextbookItem', textbookResponse],
    status: [200, 400, 404],
  },
  'POST /api/textbooks': {
    summary: 'Add a textbook',
    body: ['Textbook', textbookInput],
    response: ['TextbookItem', textbookResponse],
    status: [201, 400],
  },
  'POST /api/textbooks/from-link': {
    summary:
      'Read a Yes24 or Kyobo Book Centre product link with Claude and return its title, author and edition without saving; only https links on those stores are fetched',
    body: ['TextbookLink', textbookLinkInput],
    response: ['TextbookDraft', textbookDraftResponse],
    status: [200, 400, 413, 422, 429, 502, 503, 504],
  },
  'PUT /api/textbooks/:id': {
    summary: 'Replace a textbook',
    body: ['Textbook', textbookInput],
    response: ['TextbookItem', textbookResponse],
    status: [200, 400, 404],
  },
  'DELETE /api/textbooks/:id': {
    summary:
      'Delete a textbook with its contents, exercises and stored files; refused while a study log or schedule uses it',
    status: [204, 400, 404, 409, 502, 503],
  },

  'GET /api/textbooks/:textbookId/contents': {
    summary: 'Get the contents tree of a textbook',
    response: ['ContentTree', contentTreeResponse],
    status: [200, 400, 404],
  },
  'POST /api/textbooks/:textbookId/contents': {
    summary: 'Add a contents entry, last among its siblings',
    body: ['ContentCreate', contentCreateInput],
    response: ['ContentItem', contentResponse],
    status: [201, 400, 404],
  },
  'POST /api/textbooks/:textbookId/contents/bulk': {
    summary: 'Add pasted contents entries in reading order; returns the whole tree',
    body: ['ContentBulk', contentBulkInput],
    response: ['ContentTree', contentTreeResponse],
    status: [201, 400, 404, 413],
  },
  'PUT /api/textbooks/:textbookId/contents/order': {
    summary: 'Reorder the children of one contents entry; returns the whole tree',
    body: ['ContentOrder', contentOrderInput],
    response: ['ContentTree', contentTreeResponse],
    status: [200, 400, 404],
  },
  'PUT /api/textbooks/:textbookId/contents/:id': {
    summary: 'Rename a contents entry',
    body: ['ContentUpdate', contentUpdateInput],
    response: ['ContentItem', contentResponse],
    status: [200, 400, 404],
  },
  'DELETE /api/textbooks/:textbookId/contents/:id': {
    summary:
      'Delete a contents entry with its children, exercises and stored files; refused while a study log or schedule uses it',
    status: [204, 400, 404, 409, 502, 503],
  },

  'GET /api/textbooks/:textbookId/contents/:contentId/exercises': {
    summary: 'List the exercises of one chapter',
    response: ['ExerciseList', exerciseListResponse],
    status: [200, 400, 404],
  },
  'POST /api/textbooks/:textbookId/contents/:contentId/exercises': {
    summary: 'Add an exercise to a chapter',
    body: ['Exercise', exerciseInput],
    headers: { 'Idempotency-Key': idempotencyKey },
    response: ['ExerciseItem', exerciseResponse],
    status: [201, 400, 404, 409],
  },
  'POST /api/textbooks/:textbookId/contents/:contentId/exercises/extract': {
    summary:
      'Read problems or answers from an uploaded PDF or image with Claude, without saving; multipart/form-data with fields file and kind, header X-Requested-With: study-log',
    response: ['Extraction', extractionResponse],
    status: [200, 400, 403, 404, 409, 413, 415, 422, 429, 502, 503],
  },
  'POST /api/textbooks/:textbookId/contents/:contentId/key-sentences': {
    summary:
      'Pick the important sentences (definitions, theorems, properties, key claims, summaries, formulas) out of a section with Claude, without saving; multipart/form-data with a file field (PDF, JPEG or PNG) or a text field, header X-Requested-With: study-log',
    response: ['KeySentences', keySentencesResponse],
    status: [200, 400, 403, 404, 409, 413, 415, 429, 502, 503, 504],
  },
  'POST /api/textbooks/:textbookId/contents/:contentId/exercises/bulk': {
    summary: 'Save reviewed problems with their answers into a chapter, all or nothing',
    body: ['ExerciseBulk', exerciseBulkInput],
    headers: { 'Idempotency-Key': idempotencyKey },
    response: ['ExerciseList', exerciseListResponse],
    status: [201, 400, 404, 409, 413],
  },
  'PUT /api/textbooks/:textbookId/contents/:contentId/exercises/answers': {
    summary: 'Save answers matched to exercises of a chapter, all or nothing',
    body: ['ExerciseAnswers', answersInput],
    response: ['AnswersSaved', answersSavedResponse],
    status: [200, 400, 404, 413],
  },
  'GET /api/textbooks/:textbookId/exercises': {
    summary: 'List the exercises of a textbook, optionally of one chapter or only important ones',
    query: textbookListQuery,
    response: ['ExerciseList', exerciseListResponse],
    status: [200, 400, 404],
  },

  'GET /api/exercises/:id/files': {
    summary: 'List the files stored for an exercise',
    response: ['ExerciseFileList', exerciseFileList],
    status: [200, 400, 404],
  },
  'POST /api/exercises/:id/files': {
    summary:
      'Upload one PDF, JPEG or PNG file for an exercise (at most 20 MB); multipart/form-data with fields file and role, header X-Requested-With: study-log',
    response: ['ExerciseFile', exerciseFileOne],
    status: [201, 400, 403, 404, 413, 415, 502, 503],
  },
  'GET /api/exercise-files/:fileId': {
    summary: 'Get the details of a stored file',
    response: ['ExerciseFile', exerciseFileOne],
    status: [200, 400, 404],
  },
  'GET /api/exercise-files/:fileId/content': {
    summary: 'Download the stored file itself',
    status: [200, 400, 404, 502, 503],
  },
  'GET /api/exercises/:id/attempts': {
    summary: 'List the attempts at an exercise, newest first',
    response: ['ExerciseAttemptList', exerciseAttemptList],
    status: [200, 400, 404],
  },
  'POST /api/exercises/:id/attempts': {
    summary:
      'Record an attempt: correct or wrong, whether a hint was used, on a date (default today)',
    body: ['ExerciseAttempt', attemptInput],
    headers: { 'Idempotency-Key': idempotencyKey },
    response: ['ExerciseAttemptSaved', exerciseAttemptOne],
    status: [201, 400, 404, 409],
  },
  'POST /api/exercise-attempts/:id/feedback': {
    summary:
      'Ask Claude for a hint, a grade or an explanation of a solution (JSON text, or multipart with a JPEG or PNG photo); stored per attempt',
    body: ['ExerciseFeedback', feedbackInput],
    response: ['ExerciseFeedbackSaved', exerciseFeedbackSaved],
    status: [201, 400, 403, 404, 415, 422, 429, 502, 503, 504],
  },
  'DELETE /api/exercise-attempts/:id': { summary: 'Delete an attempt', status: [204, 400, 404] },
  'DELETE /api/exercise-files/:fileId': {
    summary: 'Delete a stored file',
    status: [204, 400, 404, 502, 503],
  },

  'GET /api/exercises/:id': {
    summary: 'Get one exercise',
    response: ['ExerciseSaved', exerciseOne],
    status: [200, 400, 404],
  },
  'PUT /api/exercises/:id': {
    summary: 'Replace an exercise',
    body: ['Exercise', exerciseInput],
    response: ['ExerciseSaved', exerciseOne],
    status: [200, 400, 404],
  },
  'PATCH /api/exercises/:id/important': {
    summary: 'Set or clear the important mark of an exercise',
    body: ['ExerciseImportant', importantInput],
    response: ['ExerciseSaved', exerciseOne],
    status: [200, 400, 404],
  },
  'DELETE /api/exercises/:id': {
    summary: 'Delete an exercise with its stored files',
    status: [204, 400, 404, 502, 503],
  },
  'GET /api/exercises/:id/answer': {
    summary: 'Get the answer of an exercise, or null',
    response: ['ExerciseAnswerResult', exerciseAnswerBody],
    status: [200, 400, 404],
  },
  'PUT /api/exercises/:id/answer': {
    summary: 'Write the answer of an exercise, replacing the existing one',
    body: ['ExerciseAnswer', answerInput],
    response: ['ExerciseAnswerSaved', exerciseAnswerSaved],
    status: [200, 400, 404],
  },
  'DELETE /api/exercises/:id/answer': {
    summary: 'Delete the answer of an exercise',
    status: [204, 400, 404],
  },
  'GET /api/exercises/:id/translation': {
    summary: 'Get the saved translation of an exercise, or null',
    response: ['ExerciseTranslationResult', exerciseTranslation],
    status: [200, 400, 404],
  },
  'POST /api/exercises/:id/translation': {
    summary: 'Translate an exercise and its answer with Claude and save the result',
    response: ['ExerciseTranslationSaved', exerciseTranslationSaved],
    status: [200, 400, 404, 409, 415, 422, 429, 502, 503],
  },
  // #533: the Level menu routes come with the central module (project-standards#1268).
  ...levelOperations,
};

const statusText: Record<number, string> = {
  200: 'Success',
  201: 'Created',
  204: 'Success, no content',
  400: 'Input validation failed or a referenced item does not exist',
  401: 'Sign-in required (no session from the shared sign-in)',
  403: 'The X-Requested-With header the app sends is missing',
  404: 'No target',
  409: 'Duplicate, conflict, or the item is in use or in the wrong state',
  413: 'Request size limit exceeded',
  415: 'Unsupported content type or file type',
  422: 'The file or text cannot be processed',
  429: 'Too many requests to an external service',
  500: 'Server error',
  502: 'An external service (file storage, Claude) failed',
  503: 'An external service (sign-in, file storage, holidays, Claude) is unavailable or not configured',
};

export const document = buildOpenApi({
  title: 'Study Log API',
  description:
    'Dates are YYYY-MM-DD (Asia/Seoul). Every error response is { error: English message }.',
  errorDescription: 'English error message',
  operations,
  statusText,
});
