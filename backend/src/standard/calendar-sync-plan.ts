// Managed file. Edit it in sirloinbh/project-standards templates/google-calendar/backend/src/standard/
import { createHash } from 'node:crypto';

// What the sync does to make Google match the app (#1723, from study-log#366): a pure comparison, so it is tested
// without a database or Google. `S` is the app's own list of source names, such as 'schedule_item' | 'review'.
export type Wanted<S extends string = string> = {
  source: S;
  sourceId: number;
  date: string;
  summary: string;
};
export type Mapped<S extends string = string> = Wanted<S> & { eventId: string };

export type Plan<S extends string = string> = {
  create: Wanted<S>[];
  update: Mapped<S>[];
  remove: Mapped<S>[];
};

const key = (item: { source: string; sourceId: number }) => `${item.source}:${item.sourceId}`;

// The id the app gives an item's event (study-log#782). It is the same on every try, so an insert whose answer was lost
// is found again instead of made twice. Google keeps the id of a deleted event, so an item whose event was deleted
// moves on to the next generation. Hex digits are within the characters Google allows (a-v and 0-9).
// Never change what is hashed: the ids of the events already in people's calendars would no longer match.
export const eventIdFor = (
  calendarId: string,
  item: { source: string; sourceId: number },
  generation: number,
) =>
  createHash('sha256')
    .update(JSON.stringify([calendarId, item.source, Number(item.sourceId), generation]))
    .digest('hex');

export function planSync<S extends string>(wanted: Wanted<S>[], mapped: Mapped<S>[]): Plan<S> {
  const have = new Map(mapped.map((item) => [key(item), item]));
  const want = new Set(wanted.map(key));
  const plan: Plan<S> = { create: [], update: [], remove: [] };
  for (const item of wanted) {
    const existing = have.get(key(item));
    if (!existing) plan.create.push(item);
    else if (existing.date !== item.date || existing.summary !== item.summary)
      plan.update.push({ ...item, eventId: existing.eventId });
  }
  for (const item of mapped) if (!want.has(key(item))) plan.remove.push(item);
  return plan;
}
