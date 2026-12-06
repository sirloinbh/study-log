import { z } from 'zod/v4';

import { codingResults, codingSites } from './coding-problems.js';

// What the /api/coding routes send (#670), described for the OpenAPI document and checked in the API tests with
// expectResponse. They only describe the answers the routes already give.

const id = z.number().int();
const day = z.string();
const site = z.enum(codingSites);
const result = z.enum(codingResults);

export const codingAttemptShape = z.object({
  id,
  date: day,
  result,
  language: z.string(),
  notes: z.string(),
  code: z.string(),
});

const problemShape = z.object({
  id,
  site,
  problemKey: z.string(),
  title: z.string(),
  url: z.string().nullable(),
  level: z.number().int().nullable(),
  tags: z.array(z.string()),
  difficulty: z.enum(['Easy', 'Medium', 'Hard']).nullable(),
  memo: z.string(),
});

const problemListItem = problemShape.extend({
  attemptCount: z.number().int(),
  lastAttemptDate: day.nullable(),
  lastResult: result.nullable(),
});

export const codingProblemList = z.object({ problems: z.array(problemListItem) });
export const codingProblemDetail = z.object({
  problem: problemShape,
  attempts: z.array(codingAttemptShape),
});
// A new problem answers with the columns it was saved with and its first attempt, if one was sent.
export const codingProblemCreated = z.object({
  problem: problemShape.omit({ difficulty: true }),
  attempts: z.array(codingAttemptShape),
});
export const codingProblemOne = z.object({ problem: problemShape });
export const codingAttemptOne = z.object({ attempt: codingAttemptShape });

export const solvedAcProblem = z.object({
  problem: z.object({
    id,
    title: z.string(),
    level: z.number().int(),
    tags: z.array(z.string()),
    url: z.string(),
  }),
  // Where the fields came from: solved.ac, or the goal list when solved.ac blocks the server (#686).
  source: z.enum(['solved.ac', 'goal list']),
});

export const codingImportCounts = z.object({
  added: z.number().int(),
  skipped: z.number().int(),
  total: z.number().int(),
});

const tableRow = z.object({
  site,
  problemKey: z.string(),
  title: z.string(),
  url: z.string().nullable(),
  level: z.number().int().nullable(),
  order: z.number().int().nullable(),
  stage: z.string(),
  topic: z.string(),
  whenToSolve: z.string(),
  problemId: id.nullable(),
  attemptCount: z.number().int(),
  hasCode: z.boolean(),
  status: result.nullable(),
  solvedOn: day.nullable(),
});
export const codingTable = z.object({
  problems: z.array(tableRow),
  notes: z.array(z.object({ stage: z.string(), topic: z.string(), learnFirst: z.string() })),
});

const period = z.object({ attempts: z.number().int(), solved: z.number().int() });
export const codingSummary = z.object({
  today: period,
  week: period,
  streak: z.number().int(),
  lastLanguage: z.string(),
});

// The goal lists (#425).
const goalProgress = z.object({
  total: z.number().int(),
  solved: z.number().int(),
  late: z.number().int(),
  weekPlanned: z.number().int(),
  weekSolved: z.number().int(),
});
const goalState = z.enum(['solved', 'late', 'left']);
const goalItem = z.object({
  id,
  listId: id,
  site: z.string(),
  problemKey: z.string(),
  title: z.string(),
  group: z.string(),
  topic: z.string(),
  level: z.number().int().nullable(),
  position: z.number().int(),
  problemId: id.nullable(),
  targetDate: day.nullable(),
  dueDate: day.nullable(),
  attemptCount: z.number().int(),
  solvedDate: day.nullable(),
  state: goalState,
});
const goalList = z.object({ id, name: z.string(), targetDate: day.nullable() });

export const codingGoalOverview = z.object({
  lists: z.array(
    goalList.extend(goalProgress.shape).extend({
      alreadyLogged: z.number().int(),
      next: z.array(goalItem),
    }),
  ),
});
export const codingGoalToday = z.object({
  date: day,
  lists: z.array(
    z.object({
      id,
      name: z.string(),
      planned: z.array(goalItem),
      solved: z.array(goalItem),
      next: z.array(goalItem),
    }),
  ),
});
export const codingGoalDetail = z.object({
  list: goalList,
  progress: goalProgress,
  today: day,
  items: z.array(goalItem),
});

const importPlan = z.object({
  listExists: z.boolean(),
  total: z.number().int(),
  willAdd: z.number().int(),
  willUpdate: z.number().int(),
  unchanged: z.number().int(),
  notInFile: z.number().int(),
  alreadyLogged: z.number().int(),
  attemptsToAdd: z.number().int(),
  skipped: z.array(z.object({ row: z.number().int(), reason: z.string() })),
  blank: z.number().int(),
  sample: z.array(
    z.object({
      site: z.string(),
      problemKey: z.string(),
      title: z.string(),
      topic: z.string(),
      level: z.number().int().nullable(),
    }),
  ),
});
// A dry run answers with the plan alone; a real import also names the list.
export const codingGoalImportResult = z.union([
  z.object({ id, plan: importPlan }),
  z.object({ plan: importPlan }),
]);
export const codingGoalSummaryImported = z.object({ topics: z.number().int() });
export const codingGoalInspect = z.object({
  sheets: z.array(
    z.object({
      name: z.string(),
      headers: z.array(z.string()),
      rowCount: z.number().int(),
      tooLong: z.boolean(),
      preview: z.array(z.array(z.string())),
      mapping: z.record(z.string(), z.number().int()),
      summary: z.boolean(),
    }),
  ),
});
