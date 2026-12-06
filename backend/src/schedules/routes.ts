import { type Request, type Response, Router } from 'express';
import type { Pool, PoolClient } from 'pg';

import { auditChange } from '../audit-log.js';
import { HolidayError, type HolidayFetcher, loadHolidays } from '../holidays.js';
import { fingerprintOf, oncePerKey, requestKeyOf } from '../request-keys.js';
import { inTransaction } from '../sql.js';
import { parseId } from '../standard/http.js';
import { findItem, lockSchedules, moveOverdue } from './item-queries.js';
import { plannedItems } from './plan.js';
import {
  deleteSchedule,
  type ItemState,
  listSchedules,
  loadSchedule,
  renameSchedule,
} from './queries.js';
import { moveInput, scheduleCreateInput, scheduleUpdateInput } from './schemas.js';
import {
  catchUp,
  chaptersInRange,
  completeDay,
  createDateError,
  createSchedule,
  itemNotFound,
  moveDay,
  notFound,
  reopenDay,
  type Reply,
} from './service.js';

// Study schedules (#34): /api/schedules. Rules in docs/decisions/schedule-rules.md.
export function scheduleRoutes(pool: Pool, today: () => string, fetcher: HolidayFetcher) {
  const router = Router();

  // A change to one day: under the schedule's lock, after moving what is behind, so it acts on the
  // dates being shown. A reply of 4xx changes nothing.
  const changeItem = async (
    req: Request,
    res: Response,
    what: string,
    change: (
      client: PoolClient,
      id: number,
      item: ItemState,
      date: string,
    ) => Promise<Reply | void>,
  ) => {
    const scheduleId = parseId(req.params['id'], 'schedule');
    const itemId = parseId(req.params['itemId'], 'schedule item');
    const date = today();
    const reply = await inTransaction<Reply>(
      pool,
      async (client) => {
        if (!(await lockSchedules(client, [scheduleId]))) return { status: 404, body: notFound };
        await moveOverdue(client, scheduleId, date);
        const item = await findItem(client, itemId, scheduleId);
        if (!item) return { status: 404, body: itemNotFound };
        const refused = await change(client, itemId, item, date);
        if (refused) return refused;
        await auditChange(req, res, client, 'update', 'schedule_item', itemId, {
          scheduleId,
          change: what,
        });
        return { status: 200, body: await loadSchedule(client, scheduleId) };
      },
      (result) => result.status < 400,
    );
    res.status(reply.status).json(reply.body);
  };

  router.post('/:id/items/:itemId/complete', (req, res) =>
    changeItem(req, res, 'complete', completeDay),
  );

  router.post('/:id/items/:itemId/reopen', (req, res) => changeItem(req, res, 'reopen', reopenDay));

  router.put('/:id/items/:itemId/date', async (req, res) => {
    const input = moveInput.parse(req.body);
    await changeItem(req, res, 'move', (client, id, item, date) =>
      moveDay(client, id, item, date, input),
    );
  });

  router.get('/', async (_req, res) => {
    res.json({ schedules: await listSchedules(pool) });
  });

  router.get('/:id', async (req, res) => {
    const found = await loadSchedule(pool, parseId(req.params.id, 'schedule'));
    if (!found) return void res.status(404).json(notFound);
    res.json(found);
  });

  router.post('/', async (req, res) => {
    const input = scheduleCreateInput.parse(req.body);
    const dateError = createDateError(input, today());
    if (dateError) return void res.status(400).json({ error: dateError });
    // Before the holidays, so a range that cannot work calls no API. Checked again under lock.
    if (input.chapters) {
      const chosen = await chaptersInRange(pool, input.chapters);
      if ('error' in chosen) return void res.status(400).json({ error: chosen.error });
    }
    let holidays: Set<string>;
    try {
      // Before the transaction: this may call the API (rule section 3).
      holidays = await loadHolidays(
        pool,
        fetcher,
        Number(input.startDate.slice(0, 4)),
        Number(input.endDate.slice(0, 4)),
      );
    } catch (error) {
      // The global handler would answer this with a general 500.
      if (!(error instanceof HolidayError)) throw error;
      return void res.status(error.status).json({ error: error.message });
    }
    const items = plannedItems(input.startDate, input.endDate, holidays, input);
    if (items.length === 0)
      return void res.status(400).json({ error: 'No day in this period has a target time' });
    // A retry with the same Idempotency-Key gets the first answer and adds nothing (#582).
    const key = requestKeyOf(req);
    const reply = await inTransaction(pool, (client) =>
      oncePerKey(client, key, fingerprintOf(req, input), () =>
        createSchedule(client, input, items, (id) =>
          auditChange(req, res, client, 'create', 'schedule', id, {
            title: input.title,
            startDate: input.startDate,
            endDate: input.endDate,
          }),
        ),
      ),
    );
    res.status(reply.status).json(reply.body);
  });

  router.put('/:id', async (req, res) => {
    const id = parseId(req.params.id, 'schedule');
    const input = scheduleUpdateInput.parse(req.body);
    const updated = await inTransaction(pool, async (client) => {
      const changed = await renameSchedule(client, id, input.title);
      if (changed)
        await auditChange(req, res, client, 'update', 'schedule', id, { title: input.title });
      return changed;
    });
    if (!updated) return void res.status(404).json(notFound);
    await catchUp(pool, today(), id);
    // Deleted right after the update, by another tab.
    const found = await loadSchedule(pool, id);
    if (!found) return void res.status(404).json(notFound);
    res.json(found);
  });

  // Its items go with it.
  router.delete('/:id', async (req, res) => {
    const id = parseId(req.params.id, 'schedule');
    const deleted = await inTransaction(pool, async (client) => {
      const removed = await deleteSchedule(client, id);
      if (removed) await auditChange(req, res, client, 'delete', 'schedule', id, removed);
      return removed;
    });
    if (!deleted) return void res.status(404).json(notFound);
    res.status(204).end();
  });

  return router;
}
