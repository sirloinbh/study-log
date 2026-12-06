import type { GoalItem, Skipped } from '../coding-goal-import.js';
import { progressOf, stateOf } from '../coding-goal-progress.js';
import { defaultUrl } from '../coding-problems.js';
import {
  countLogged,
  type Db,
  findListId,
  getList,
  type GoalItemRow,
  insertAttempts,
  insertItems,
  insertList,
  insertProblems,
  listAll,
  loadItems,
  lockImport,
  setListTarget,
  setMemos,
  solvedItemIds,
  type Stored,
  storedItems,
  updateItems,
} from './queries.js';

export type ImportPlan = {
  listExists: boolean;
  total: number;
  willAdd: number;
  willUpdate: number;
  unchanged: number;
  // Items of the list that the file no longer holds; they stay.
  notInFile: number;
  // Items whose problem already has a row in the problem log.
  alreadyLogged: number;
  // Attempts the first import adds from the sheet's own progress columns; none for a re-import.
  attemptsToAdd: number;
  skipped: Skipped[];
  blank: number;
  sample: Pick<GoalItem, 'site' | 'problemKey' | 'title' | 'topic' | 'level'>[];
};

export type Mapped = { items: GoalItem[]; skipped: Skipped[]; blank: number };

const identity = (site: string, key: string) => `${site}:${key}`;
const same = (a: Stored, b: GoalItem) =>
  a.title === b.title &&
  a.group === b.group &&
  a.topic === b.topic &&
  a.level === b.level &&
  // A target date the file does not give leaves the stored one alone.
  (b.targetDate === null || a.targetDate === b.targetDate) &&
  a.whenToSolve === b.whenToSolve &&
  a.position === b.position;

// Sorts the file's items against the stored ones: new, changed, unchanged, and stored but not in the file.
export function diffItems(stored: Stored[], items: GoalItem[]) {
  const byKey = new Map(stored.map((row) => [identity(row.site, row.problemKey), row]));
  const toAdd: GoalItem[] = [];
  const toUpdate: GoalItem[] = [];
  let unchanged = 0;
  const inFile = new Set<string>();
  for (const item of items) {
    const key = identity(item.site, item.problemKey);
    inFile.add(key);
    const current = byKey.get(key);
    if (!current) toAdd.push(item);
    else if (same(current, item)) unchanged += 1;
    else toUpdate.push(item);
  }
  const notInFile = [...byKey.keys()].filter((key) => !inFile.has(key)).length;
  return { toAdd, toUpdate, unchanged, notInFile };
}

// Compares the file's items with the list of the same name, and with the problem log.
export async function plan(db: Db, name: string, mapped: Mapped) {
  const listId = await findListId(db, name);
  const stored = listId === undefined ? [] : await storedItems(db, listId);
  const { toAdd, toUpdate, unchanged, notInFile } = diffItems(stored, mapped.items);
  const summary: ImportPlan = {
    listExists: listId !== undefined,
    total: mapped.items.length,
    willAdd: toAdd.length,
    willUpdate: toUpdate.length,
    unchanged,
    notInFile,
    alreadyLogged: await countLogged(db, mapped.items),
    attemptsToAdd: listId === undefined ? mapped.items.filter((i) => i.attempt).length : 0,
    skipped: mapped.skipped,
    blank: mapped.blank,
    sample: mapped.items.slice(0, 5).map(({ site, problemKey, title, topic, level }) => ({
      site,
      problemKey,
      title,
      topic,
      level,
    })),
  };
  return { summary, listId, toAdd, toUpdate };
}

// Does the import inside the caller's transaction. `audit` writes the one audit row, with counts only.
export async function importGoals(
  db: Db,
  input: { name: string; targetDate?: string | undefined; mapped: Mapped },
  audit: (
    action: 'create' | 'update',
    listId: number,
    detail: Record<string, unknown>,
  ) => Promise<unknown>,
) {
  await lockImport(db);
  const found = await plan(db, input.name, input.mapped);
  let listId = found.listId;
  if (listId === undefined) listId = await insertList(db, input.name, input.targetDate ?? null);
  else if (input.targetDate) await setListTarget(db, listId, input.targetDate);
  if (found.toAdd.length > 0) await insertItems(db, listId, found.toAdd);
  if (found.toUpdate.length > 0) await updateItems(db, listId, found.toUpdate);
  // The sheet's own progress becomes attempts on the first import only (user decision 2026-11-26).
  let attemptsAdded = 0;
  let problemsAdded = 0;
  // A note cell becomes the problem memo (#558), only where the problem has none yet.
  const marked = found.listId === undefined ? found.toAdd.filter((i) => i.attempt || i.note) : [];
  if (marked.length > 0) {
    problemsAdded = await insertProblems(db, marked, defaultUrl);
    const withAttempt = marked.filter((i) => i.attempt);
    attemptsAdded = await insertAttempts(db, withAttempt);
    const withNote = marked.filter((i) => i.note);
    if (withNote.length > 0) await setMemos(db, withNote);
  }
  // One audit row for the import with counts only, not one per problem.
  if (found.toAdd.length > 0 || found.toUpdate.length > 0 || !found.listId)
    await audit(found.listId === undefined ? 'create' : 'update', listId, {
      name: input.name,
      added: found.toAdd.length,
      updated: found.toUpdate.length,
      attempts: attemptsAdded,
      problems: problemsAdded,
    });
  return { listId, plan: found.summary, created: found.listId === undefined };
}

const nextCount = 3;
const withState = (items: GoalItemRow[], today: string) =>
  items.map((item) => ({ ...item, state: stateOf(item, today) }));
const nextOf = (own: ReturnType<typeof withState>) =>
  own.filter((item) => item.state !== 'solved').slice(0, nextCount);

// Each list with its progress and the next problems to solve, in order.
export async function overview(db: Db, day: string) {
  const lists = await listAll(db);
  const items = withState(await loadItems(db), day);
  return lists.map((list) => {
    const own = items.filter((item) => item.listId === list.id);
    return {
      ...list,
      ...progressOf(own, day),
      alreadyLogged: own.filter((item) => item.problemId !== null).length,
      next: nextOf(own),
    };
  });
}

// What the day log shows (#426): per list, the problems due on the day, the ones solved on the day
// and the next ones in order.
export async function dayView(db: Db, day: string) {
  const lists = await listAll(db);
  const items = withState(await loadItems(db), day);
  const solvedToday = await solvedItemIds(db, day);
  return lists.map((list) => {
    const own = items.filter((item) => item.listId === list.id);
    return {
      id: list.id,
      name: list.name,
      planned: own.filter((item) => item.dueDate === day),
      solved: own.filter((item) => solvedToday.has(item.id)),
      next: nextOf(own),
    };
  });
}

// One list with its items; undefined when there is no such list.
export async function listDetail(db: Db, id: number, day: string) {
  const list = await getList(db, id);
  if (!list) return undefined;
  const items = withState(await loadItems(db, id), day);
  return { list, progress: progressOf(items, day), today: day, items };
}
