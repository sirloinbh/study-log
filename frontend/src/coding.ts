export type Site = 'baekjoon' | 'leetcode' | 'other';
export type Result = 'solved' | 'partial' | 'failed';

export const siteLabels: Record<Site, string> = {
  baekjoon: 'Baekjoon',
  leetcode: 'LeetCode',
  other: 'Other',
};
export const resultLabels: Record<Result, string> = {
  solved: 'Solved',
  partial: 'Partly solved',
  failed: 'Not solved',
};

export type Attempt = {
  id: number;
  date: string;
  result: Result;
  language: string;
  notes: string;
  // The answer code of the attempt (#557).
  code: string;
};

// One row of the problem tables (#555): GET /api/coding/table.
export type TableRow = {
  site: Site;
  problemKey: string;
  title: string;
  url: string | null;
  level: number | null;
  // The place in the goal list (curriculum order), or null for a problem no list names.
  order: number | null;
  stage: string;
  topic: string;
  // When an extra problem is good to solve, or empty.
  whenToSolve: string;
  // The row in the problem log, once the problem has one.
  problemId: number | null;
  attemptCount: number;
  // Whether an attempt has answer code.
  hasCode: boolean;
  // The result and the day of the latest attempt.
  status: Result | null;
  solvedOn: string | null;
};

// What to learn first for a stage and topic, from the stage summary sheet.
export type TopicNote = { stage: string; topic: string; learnFirst: string };

// The marks of the status column: O solved alone, △ solved after reading a solution (solve it
// again), X not solved. The attempt results they are stored as are in `markResult`.
export const statusMarks = [
  { mark: 'O', result: 'solved', label: 'Solved alone' },
  { mark: '△', result: 'partial', label: 'Solved after reading a solution, solve again' },
  { mark: 'X', result: 'failed', label: 'Not solved' },
] as const satisfies readonly { mark: string; result: Result; label: string }[];

export const tierGroups = [
  'Bronze',
  'Silver',
  'Gold',
  'Platinum',
  'Diamond',
  'Ruby',
  'Unrated',
] as const;
export type TierGroup = (typeof tierGroups)[number];

// The table a level belongs to: 1 to 5 Bronze ... 26 to 30 Ruby; no level, 0 or above 30 is Unrated.
export function tierGroupOf(level: number | null): TierGroup {
  if (level === null || level < 1 || level > 30) return 'Unrated';
  return tierGroups[Math.floor((level - 1) / 5)] ?? 'Unrated';
}

// Same limits as the API; the server still validates.
export const codingLimits = {
  key: 100,
  title: 200,
  url: 500,
  language: 30,
  notes: 5000,
  code: 20000,
} as const;

// What the attempt fields hold while typing: text, turned into the request by `attemptBody`.
export type AttemptDraft = {
  date: string;
  result: Result;
  language: string;
  notes: string;
};

export const emptyAttempt = (date: string): AttemptDraft => ({
  date,
  result: 'solved',
  language: 'Python',
  notes: '',
});

export const draftOf = (attempt: Attempt): AttemptDraft => ({
  date: attempt.date,
  result: attempt.result,
  language: attempt.language,
  notes: attempt.notes,
});

export const sameAttempt = (a: AttemptDraft, b: AttemptDraft) =>
  a.date === b.date && a.result === b.result && a.language === b.language && a.notes === b.notes;

export function attemptBody(draft: AttemptDraft) {
  return { date: draft.date, result: draft.result, language: draft.language, notes: draft.notes };
}

const tiers = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Ruby'];
const numerals = ['I', 'II', 'III', 'IV', 'V'];

// The solved.ac tier of a level: 1 is Bronze V, 5 is Bronze I, 6 is Silver V ... 30 is Ruby I.
export function tierLabel(level: number | null) {
  if (level === null) return undefined;
  if (level === 0) return 'Unrated';
  if (level > 30) return 'Master';
  return `${tiers[Math.floor((level - 1) / 5)]} ${numerals[4 - ((level - 1) % 5)]}`;
}

export type SolvedProblem = {
  id: number;
  title: string;
  level: number;
  tags: string[];
  url: string;
};
export type ImportResult = { added: number; skipped: number; total: number };

// Goal lists imported from an Excel file (#425): the same shapes as /api/coding/goals.
export const goalFields = [
  'key',
  'title',
  'url',
  'level',
  'topic',
  'group',
  'order',
  'targetDate',
  'whenToSolve',
  'status',
  'solvedDate',
  'note',
] as const;
export type GoalField = (typeof goalFields)[number];
export type GoalMapping = Partial<Record<GoalField, number>>;
export const goalFieldLabels: Record<GoalField, string> = {
  key: 'Problem number',
  title: 'Title',
  url: 'Link',
  level: 'Difficulty tier',
  topic: 'Topic',
  group: 'Stage',
  order: 'Order',
  targetDate: 'Target date',
  whenToSolve: 'When to solve',
  status: 'Done mark (O, △, X)',
  solvedDate: 'Solved date',
  note: 'Note',
};
export const maxGoalFileBytes = 2 * 1024 * 1024;

export type InspectedSheet = {
  name: string;
  headers: string[];
  rowCount: number;
  tooLong: boolean;
  preview: string[][];
  mapping: GoalMapping;
  // The stage summary sheet: imported as topic notes, not as problems.
  summary: boolean;
};
export type GoalPlan = {
  listExists: boolean;
  total: number;
  willAdd: number;
  willUpdate: number;
  unchanged: number;
  notInFile: number;
  alreadyLogged: number;
  attemptsToAdd: number;
  skipped: { row: number; reason: string }[];
  blank: number;
  sample: { site: Site; problemKey: string; title: string; topic: string; level: number | null }[];
};
export type GoalProgress = {
  total: number;
  solved: number;
  late: number;
  weekPlanned: number;
  weekSolved: number;
};
export type GoalState = 'solved' | 'late' | 'left';
// One problem of a goal list with the state of its problem in the log (#426).
export type GoalItem = {
  id: number;
  listId: number;
  site: Site;
  problemKey: string;
  title: string;
  group: string;
  topic: string;
  level: number | null;
  targetDate: string | null;
  // The item's own target date, else the list's.
  dueDate: string | null;
  position: number;
  // The problem's row in the log, once there is one.
  problemId: number | null;
  attemptCount: number;
  // The day of the latest solved attempt: the item counts as solved.
  solvedDate: string | null;
  state: GoalState;
};
export type GoalListRow = GoalProgress & {
  id: number;
  name: string;
  targetDate: string | null;
  alreadyLogged: number;
  // The next problems to solve, in the list's order.
  next: GoalItem[];
};
export type GoalDay = {
  date: string;
  lists: { id: number; name: string; planned: GoalItem[]; solved: GoalItem[]; next: GoalItem[] }[];
};

export const goalStateLabel = (item: GoalItem) =>
  item.state === 'solved'
    ? `Solved ${item.solvedDate}`
    : item.state === 'late'
      ? `Late, was due ${item.dueDate}`
      : item.dueDate
        ? `Due ${item.dueDate}`
        : 'Left';

// The column choices of a sheet: "A: Problem number" for each header cell.
export function columnLabel(index: number, header: string | undefined) {
  const letter = String.fromCharCode(65 + (index % 26));
  const name = (header ?? '').trim();
  return name ? `${letter}: ${name}` : `${letter}: (no header)`;
}

// The list name suggested for a file and a sheet: "goals - 문제목록", or the file name alone for one sheet.
export function suggestedListName(fileName: string, sheet: string, sheetCount: number) {
  const base = fileName.replace(/\.xlsx$/i, '').trim() || 'Goal list';
  return (sheetCount > 1 ? `${base} - ${sheet}` : base).slice(0, 100);
}
