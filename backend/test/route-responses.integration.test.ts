import assert from 'node:assert/strict';
import { test } from 'node:test';

import { operations } from '../src/openapi.js';
import { isolatedPool, withApi } from './helpers.js';
import { expectResponse } from './standard/response.js';

const url = process.env['TEST_DATABASE_URL'];
const today = '7100-06-10';

// #672: real answers of the study log, review, retrospective, schedule and search routes against the operation
// table (the calendar sync and draft routes are checked in their own integration tests). Own schema, so other files
// running at the same time do not add rows to the lists.
test(
  'the study log, review, retrospective, schedule and search routes answer as the operation table says',
  { skip: !url },
  async (t) => {
    const pool = await isolatedPool(url, t);
    await withApi(
      pool,
      async (call) => {
        // Reads the call, checks it against the table, and hands it back.
        const check = async (
          route: string,
          path: string,
          init?: Parameters<typeof call>[1],
          expectedStatus?: number,
        ) => {
          const answer = await call(path, init);
          expectResponse(operations, route, answer);
          if (expectedStatus !== undefined) assert.equal(answer.status, expectedStatus, route);
          return answer;
        };

        // Study logs.
        const created = await check(
          'POST /api/study-logs',
          '/api/study-logs',
          {
            method: 'POST',
            body: {
              studyDate: '7100-06-09',
              startTime: '09:00',
              endTime: '10:30',
              memo: 'eigenvalues review',
              status: 'done',
              understanding: 4,
              goalAchieved: true,
            },
          },
          201,
        );
        const logId = (created.data['studyLog'] as { id: number }).id;
        await check('POST /api/study-logs', '/api/study-logs', { method: 'POST', body: {} }, 400);
        await check('GET /api/study-logs', '/api/study-logs?date=7100-06-09', undefined, 200);
        await check('GET /api/study-logs', '/api/study-logs?q=eigen&limit=100', undefined, 200);
        await check('GET /api/study-logs/:id', `/api/study-logs/${logId}`, undefined, 200);
        await check('GET /api/study-logs/:id', '/api/study-logs/999999', undefined, 404);
        await check(
          'PUT /api/study-logs/:id',
          `/api/study-logs/${logId}`,
          {
            method: 'PUT',
            body: {
              studyDate: '7100-06-09',
              startTime: '09:00',
              endTime: '10:30',
              memo: 'eigenvalues review, edited',
              status: 'done',
            },
          },
          200,
        );
        await check(
          'GET /api/study-logs/calendar',
          '/api/study-logs/calendar?month=7100-06',
          undefined,
          200,
        );
        await check(
          'GET /api/study-logs/calendar',
          '/api/study-logs/calendar?month=x',
          undefined,
          400,
        );

        // Reviews: finishing the log made round 1, due the day after it.
        for (const range of ['today', 'week', 'all']) {
          const listed = await check(
            `GET /api/reviews/${range}`,
            `/api/reviews/${range}`,
            undefined,
            200,
          );
          assert.equal((listed.data['reviews'] as unknown[]).length, 1, range);
        }
        await check('GET /api/reviews/today/count', '/api/reviews/today/count', undefined, 200);
        const reviews = await call('/api/reviews/today');
        const reviewId = (reviews.data['reviews'] as { id: number }[])[0]!.id;
        await check(
          'PUT /api/reviews/:id/due-date',
          `/api/reviews/${reviewId}/due-date`,
          { method: 'PUT', body: { dueDate: '7100-06-12' } },
          200,
        );
        await check(
          'POST /api/reviews/:id/snooze',
          `/api/reviews/${reviewId}/snooze`,
          { method: 'POST' },
          200,
        );
        const completed = await check(
          'POST /api/reviews/:id/complete',
          `/api/reviews/${reviewId}/complete`,
          { method: 'POST' },
          200,
        );
        assert.ok(completed.data['next']);
        await check(
          'POST /api/reviews/:id/complete',
          `/api/reviews/${reviewId}/complete`,
          { method: 'POST' },
          409,
        );
        await check(
          'POST /api/reviews/:id/snooze',
          '/api/reviews/999999/snooze',
          { method: 'POST' },
          404,
        );
        // Every later round, up to the last, answers `next: null` after the fifth.
        let next = completed.data['next'] as { round: number } | null;
        while (next) {
          const open = (await call('/api/reviews/all')).data['reviews'] as {
            id: number;
            round: number;
          }[];
          const round = open.find((r) => r.round === next!.round)!;
          const done = await check(
            'POST /api/reviews/:id/complete',
            `/api/reviews/${round.id}/complete`,
            { method: 'POST' },
            200,
          );
          next = done.data['next'] as { round: number } | null;
        }

        // Retrospectives.
        const period = '/api/retrospectives/weekly/7100-06-03';
        await check(
          'GET /api/retrospectives/period',
          '/api/retrospectives/period?kind=weekly&date=7100-06-09',
          undefined,
          200,
        );
        await check(
          'PUT /api/retrospectives/:kind/:start',
          period,
          { method: 'PUT', body: { body: 'A good week' } },
          200,
        );
        await check(
          'PUT /api/retrospectives/:kind/:start',
          period,
          { method: 'PUT', body: { body: '' } },
          400,
        );
        await check(
          'GET /api/retrospectives/period',
          '/api/retrospectives/period?kind=weekly&date=7100-06-09',
          undefined,
          200,
        );
        await check('GET /api/retrospectives', '/api/retrospectives?kind=weekly', undefined, 200);
        await check('DELETE /api/retrospectives/:kind/:start', period, { method: 'DELETE' }, 204);
        await check('DELETE /api/retrospectives/:kind/:start', period, { method: 'DELETE' }, 404);

        // Schedules.
        const made = await check(
          'POST /api/schedules',
          '/api/schedules',
          {
            method: 'POST',
            body: {
              title: 'Algorithms plan',
              startDate: '7100-06-10',
              endDate: '7100-06-14',
              weekdayMinutes: 60,
              restDayMinutes: 120,
            },
          },
          201,
        );
        const detail = made.data as {
          schedule: { id: number };
          items: { id: number; date: string }[];
        };
        const scheduleId = detail.schedule.id;
        const itemId = detail.items[0]!.id;
        await check('POST /api/schedules', '/api/schedules', { method: 'POST', body: {} }, 400);
        await check('GET /api/schedules', '/api/schedules', undefined, 200);
        await check('GET /api/schedules/:id', `/api/schedules/${scheduleId}`, undefined, 200);
        await check('GET /api/schedules/:id', '/api/schedules/999999', undefined, 404);
        await check(
          'PUT /api/schedules/:id',
          `/api/schedules/${scheduleId}`,
          { method: 'PUT', body: { title: 'Algorithms plan 2' } },
          200,
        );
        const itemPath = `/api/schedules/${scheduleId}/items/${itemId}`;
        await check(
          'POST /api/schedules/:id/items/:itemId/complete',
          `${itemPath}/complete`,
          { method: 'POST' },
          200,
        );
        await check(
          'POST /api/schedules/:id/items/:itemId/reopen',
          `${itemPath}/reopen`,
          { method: 'POST' },
          200,
        );
        await check(
          'PUT /api/schedules/:id/items/:itemId/date',
          `${itemPath}/date`,
          { method: 'PUT', body: { date: '7100-06-13' } },
          200,
        );

        // Search.
        const found = await check('GET /api/search', '/api/search?q=eigenvalues', undefined, 200);
        assert.ok((found.data['results'] as unknown[]).length > 0);
        await check('GET /api/search', '/api/search?q=', undefined, 400);

        await check(
          'DELETE /api/schedules/:id',
          `/api/schedules/${scheduleId}`,
          { method: 'DELETE' },
          204,
        );
        await check(
          'DELETE /api/study-logs/:id',
          `/api/study-logs/${logId}`,
          { method: 'DELETE' },
          204,
        );
      },
      {
        today: () => today,
        scheduleCatchUp: false,
        holidayFetcher: async (year: number) => [
          { date: `${year}-01-01`, name: '1월1일' },
          { date: `${year}-03-01`, name: '삼일절' },
        ],
      },
    );
  },
);
