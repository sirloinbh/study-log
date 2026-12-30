import { createHash } from 'node:crypto';

// What the sync does to make Google match the app (#366): a pure comparison, so it is tested
// without a database or Google.
export type Source = 'schedule_item' | 'review' | 'exercise_review';
export type Wanted = { source: Source; sourceId: number; date: string; summary: string };
export type Mapped = Wanted & { eventId: string };

export type Plan = { create: Wanted[]; update: Mapped[]; remove: Mapped[] };

const key = (item: { source: Source; sourceId: number }) => `${item.source}:${item.sourceId}`;

// The id the app gives an item's event (#782). It is the same on every try, so an insert whose answer was lost is found
// again instead of made twice. Google keeps the id of a deleted event, so an item whose event was deleted moves on to
// the next generation. Hex digits are within the characters Google allows (a-v and 0-9).
export const eventIdFor = (
  calendarId: string,
  item: { source: Source; sourceId: number },
  generation: number,
) =>
  createHash('sha256')
    .update(JSON.stringify([calendarId, item.source, Number(item.sourceId), generation]))
    .digest('hex');

export function planSync(wanted: Wanted[], mapped: Mapped[]): Plan {
  const have = new Map(mapped.map((item) => [key(item), item]));
  const want = new Set(wanted.map(key));
  const plan: Plan = { create: [], update: [], remove: [] };
  for (const item of wanted) {
    const existing = have.get(key(item));
    if (!existing) plan.create.push(item);
    else if (existing.date !== item.date || existing.summary !== item.summary)
      plan.update.push({ ...item, eventId: existing.eventId });
  }
  for (const item of mapped) if (!want.has(key(item))) plan.remove.push(item);
  return plan;
}
