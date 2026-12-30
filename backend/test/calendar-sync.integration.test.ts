import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';

import { Pool } from 'pg';

import { operations } from '../src/openapi.js';
import {
  type CalendarEvent,
  type GoogleCalendarClient,
  GoogleError,
} from '../src/standard/google-calendar.js';
import { isolatedPool, withApi } from './helpers.js';
import { expectResponse } from './standard/response.js';

const url = process.env['TEST_DATABASE_URL'];
const key = randomBytes(32);
const marker = 'cal366';
const today = '7003-01-01';

type Call = Parameters<Parameters<typeof withApi>[1]>[0];

// The status once no sync is waiting or running.
async function ended(call: Call) {
  for (let i = 0; i < 250; i++) {
    const { data } = await call('/api/calendar-sync/status');
    if (!data['syncing']) return data;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('the sync did not end');
}

async function sync(call: Call) {
  assert.equal((await call('/api/calendar-sync/sync', { method: 'POST' })).status, 202);
  return ended(call);
}

// A Google that keeps its events in memory.
function fakeGoogle() {
  const events = new Map<string, CalendarEvent>();
  const log: string[] = [];
  // Google keeps the id of a deleted event in use.
  const deleted = new Set<string>();
  const client: GoogleCalendarClient = {
    authUrl: (_config, state) => `https://accounts.example/auth?state=${state}`,
    exchangeCode: async (_config, code) => {
      if (code !== 'good') throw new Error('bad code');
      return 'refresh-1';
    },
    accessToken: async (_config, refresh) => {
      if (refresh !== 'refresh-1') throw new Error('unexpected refresh token');
      return 'access-1';
    },
    revoke: async () => void log.push('revoke'),
    createCalendar: async () => 'calendar-1',
    insertEvent: async (_access, _calendar, id, event) => {
      assert.match(id, /^[a-v0-9]{5,1024}$/, 'an id Google accepts');
      if (events.has(id) || deleted.has(id)) return false;
      events.set(id, event);
      log.push('insert');
      return true;
    },
    eventExists: async (_access, _calendar, id) => events.has(id),
    updateEvent: async (_access, _calendar, id, event) => {
      if (!events.has(id)) return false;
      events.set(id, event);
      log.push('update');
      return true;
    },
    deleteEvent: async (_access, _calendar, id) => {
      events.delete(id);
      deleted.add(id);
      log.push('delete');
    },
  };
  // Only this test's rows: the shared test DB may hold others.
  const mine = () =>
    [...events.entries()]
      .filter(([, event]) => event.summary.includes(marker))
      .map(([id, event]) => ({ id, summary: event.summary, date: event.date }))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { client, mine, log, all: () => events.values() };
}

// Requires a dedicated test DB with database/migrations applied. Skipped (not passed) without it.
test(
  'the calendar follows schedule items and reviews, and disconnecting stops it',
  { skip: !url },
  async (t) => {
    // Its own schema: a sync reads every schedule item and review, and the test clears the
    // calendar tables, so rows of files running at the same time would break it (#444).
    const pool = await isolatedPool(url, t);

    const google = fakeGoogle();
    const settings = () => ({
      tokenKey: key,
      config: { clientId: 'id', clientSecret: 'secret', redirectUri: 'https://x.test/cb' },
    });
    const options = {
      today: () => today,
      googleCalendarClient: google.client,
      calendarSettings: settings,
      calendarSyncDelayMs: 0,
      scheduleCatchUp: false,
    };

    await withApi(
      pool,
      async (call) => {
        const firstStatus = await call('/api/calendar-sync/status');
        expectResponse(operations, 'GET /api/calendar-sync/status', firstStatus);
        assert.deepEqual(firstStatus.data, {
          configured: true,
          connected: false,
          calendarName: 'Study log',
          connectedAt: null,
          lastSyncedAt: null,
          lastError: null,
          events: 0,
          syncing: false,
          lastResult: null,
        });
        const notConnected = await call('/api/calendar-sync/sync', { method: 'POST' });
        expectResponse(operations, 'POST /api/calendar-sync/sync', notConnected);
        assert.equal(notConnected.status, 409);

        // Sign-in: the address carries a state this server signed; the callback checks it.
        const connect = await call('/api/calendar-sync/connect', { method: 'POST' });
        expectResponse(operations, 'POST /api/calendar-sync/connect', connect);
        const state = new URL(String(connect.data['url'])).searchParams.get('state')!;
        await call('/api/calendar-sync/callback?code=bad&state=nonsense');
        assert.equal(
          (await pool.query('SELECT 1 FROM calendar_connection')).rowCount,
          0,
          'bad state',
        );
        await call(`/api/calendar-sync/callback?code=good&state=${state}`);
        const saved = await pool.query<{ enc: string; calendarId: string }>(
          'SELECT refresh_token_enc AS enc, calendar_id AS "calendarId" FROM calendar_connection',
        );
        assert.equal(saved.rows[0]!.calendarId, 'calendar-1');
        assert.ok(
          !saved.rows[0]!.enc.includes('refresh-1'),
          'the token is not stored as plain text',
        );

        // Data: a schedule with two open items and one done item, and a done study log's round 1.
        const schedule = await pool.query<{ id: number }>(
          `INSERT INTO schedules (title, start_date, end_date, weekday_minutes, rest_day_minutes)
         VALUES ($1, '7003-01-05', '7003-01-07', 90, 30) RETURNING id`,
          [`${marker} Algorithms`],
        );
        const [a, b] = (
          await pool.query<{ id: number }>(
            `INSERT INTO schedule_items (schedule_id, item_date, original_date, target_minutes)
           VALUES ($1, '7003-01-05', '7003-01-05', 90), ($1, '7003-01-06', '7003-01-06', 30)
           RETURNING id`,
            [schedule.rows[0]!.id],
          )
        ).rows;
        await pool.query(
          `INSERT INTO schedule_items (schedule_id, item_date, original_date, target_minutes, completed_on)
         VALUES ($1, '7003-01-07', '7003-01-07', 60, '7003-01-07')`,
          [schedule.rows[0]!.id],
        );
        const log = await pool.query<{ id: number }>(
          `INSERT INTO study_logs (study_date, start_time, end_time, duration_minutes, memo, status)
         VALUES ('7003-01-02', '09:00', '10:00', 60, $1, 'done') RETURNING id`,
          [`${marker} private memo`],
        );
        const review = await pool.query<{ id: number }>(
          `INSERT INTO reviews (study_log_id, round, due_date, original_due_date)
         VALUES ($1, 1, '7003-01-03', '7003-01-03') RETURNING id`,
          [log.rows[0]!.id],
        );

        const started = await call('/api/calendar-sync/sync', { method: 'POST' });
        assert.equal(started.status, 202);
        expectResponse(operations, 'POST /api/calendar-sync/sync', started);
        await ended(call);
        // The study log has no textbook, so the review is named after its date; no memo text is sent.
        assert.deepEqual(
          google.mine().map(({ summary, date }) => [summary, date]),
          [
            [`${marker} Algorithms (1 h 30 min)`, '7003-01-05'],
            [`${marker} Algorithms (30 min)`, '7003-01-06'],
          ],
          'the done item has no event',
        );

        // Moving an item moves its event: the change itself starts the sync.
        await pool.query(`UPDATE schedule_items SET item_date = '7003-01-09' WHERE id = $1`, [
          a!.id,
        ]);
        await call('/api/reviews/today/count');
        await call(`/api/reviews/${review.rows[0]!.id}/due-date`, {
          method: 'PUT',
          body: { dueDate: '7003-01-04' },
        });
        await waitFor(() => google.mine().some((event) => event.date === '7003-01-09'));
        assert.ok(google.mine().some((event) => event.date === '7003-01-09'));

        // Completing an item and deleting a schedule remove events.
        await pool.query(`UPDATE schedule_items SET completed_on = '7003-01-06' WHERE id = $1`, [
          b!.id,
        ]);
        await sync(call);
        assert.deepEqual(
          google.mine().map((event) => event.date),
          ['7003-01-09'],
        );
        const connectedStatus = await call('/api/calendar-sync/status');
        expectResponse(operations, 'GET /api/calendar-sync/status', connectedStatus);
        const status = connectedStatus.data;
        assert.equal(status['connected'], true);
        assert.equal(status['lastError'], null);
        assert.ok(status['lastSyncedAt']);

        // An exercise I got wrong has a review date (#403): it becomes an event, moves, and goes when
        // the cycle ends. Only the textbook, chapter and number are sent, never the exercise text.
        const book = await pool.query<{ id: number }>(
          'INSERT INTO textbooks (title) VALUES ($1) RETURNING id',
          [`${marker} Linear Algebra`],
        );
        const chapter = await pool.query<{ id: number }>(
          `INSERT INTO textbook_contents (textbook_id, parent_id, position, number, title)
           VALUES ($1, NULL, 0, '1', 'Vectors') RETURNING id`,
          [book.rows[0]!.id],
        );
        const exercise = await pool.query<{ id: number }>(
          `INSERT INTO exercises (textbook_id, content_id, number, body)
           VALUES ($1, $2, '3', 'private exercise text') RETURNING id`,
          [book.rows[0]!.id, chapter.rows[0]!.id],
        );
        await pool.query(
          `INSERT INTO exercise_reviews (exercise_id, step, due_date) VALUES ($1, 2, '7003-01-11')`,
          [exercise.rows[0]!.id],
        );
        await sync(call);
        assert.deepEqual(
          google.mine().map(({ summary, date }) => [summary, date]),
          [
            [`${marker} Algorithms (1 h 30 min)`, '7003-01-09'],
            [`Exercise review 2/4: ${marker} Linear Algebra, Vectors #3`, '7003-01-11'],
          ],
        );
        assert.ok(![...google.all()].some((event) => event.description.includes('private')));
        await pool.query(
          `UPDATE exercise_reviews SET step = 3, due_date = '7003-01-14' WHERE exercise_id = $1`,
          [exercise.rows[0]!.id],
        );
        await sync(call);
        assert.ok(google.mine().some((event) => event.date === '7003-01-14'));
        await pool.query('DELETE FROM exercise_reviews WHERE exercise_id = $1', [
          exercise.rows[0]!.id,
        ]);
        await sync(call);
        assert.deepEqual(
          google.mine().map((event) => event.date),
          ['7003-01-09'],
        );

        // A sync run does not repeat what is already there.
        const before = google.log.length;
        await sync(call);
        assert.equal(google.log.length, before);

        // Disconnecting forgets everything here and revokes the access.
        assert.equal((await call('/api/calendar-sync', { method: 'DELETE' })).status, 204);
        assert.ok(google.log.includes('revoke'));
        assert.equal((await pool.query('SELECT 1 FROM calendar_connection')).rowCount, 0);
        assert.equal((await pool.query('SELECT 1 FROM calendar_events')).rowCount, 0);
        assert.equal((await call('/api/calendar-sync/sync', { method: 'POST' })).status, 409);
        const gone = await call('/api/calendar-sync', { method: 'DELETE' });
        expectResponse(operations, 'DELETE /api/calendar-sync', gone);
        assert.equal(gone.status, 404);
      },
      options as never,
    );
  },
);

// #754: nobody opened the Schedules page today, so no catch-up ran before the sync.
test('a sync on a new day moves the event of an overdue day', { skip: !url }, async (t) => {
  const pool = await isolatedPool(url, t);
  const google = fakeGoogle();
  let day = '7003-01-05';
  await withApi(
    pool,
    async (call) => {
      const connect = await call('/api/calendar-sync/connect', { method: 'POST' });
      const state = new URL(String(connect.data['url'])).searchParams.get('state')!;
      await call(`/api/calendar-sync/callback?code=good&state=${state}`);
      await pool.query(
        `WITH s AS (
           INSERT INTO schedules (title, start_date, end_date, weekday_minutes, rest_day_minutes)
           VALUES ($1, '7003-01-05', '7003-01-08', 60, 60) RETURNING id
         )
         INSERT INTO schedule_items (schedule_id, item_date, original_date, target_minutes)
         SELECT s.id, d::date, d::date, 60 FROM s, unnest(ARRAY['7003-01-05', '7003-01-08']) d`,
        [`${marker} Overdue`],
      );
      await sync(call);
      const before = google.mine();
      assert.deepEqual(
        before.map((event) => event.date),
        ['7003-01-05', '7003-01-08'],
      );

      day = '7003-01-07';
      const synced = await sync(call);
      assert.deepEqual(synced['lastResult'], { created: 0, updated: 2, removed: 0 });
      assert.deepEqual(
        google.mine().map(({ id, date }) => [id, date]),
        [
          [before[0]!.id, '7003-01-07'],
          [before[1]!.id, '7003-01-10'],
        ],
        'the same events, two days later, with their gap kept',
      );
    },
    {
      today: () => day,
      googleCalendarClient: google.client,
      calendarSettings: () => ({
        tokenKey: key,
        config: { clientId: 'id', clientSecret: 'secret', redirectUri: 'https://x.test/cb' },
      }),
      calendarSyncDelayMs: 0,
      scheduleCatchUp: false,
    } as never,
  );
});

// #781: the first sync starts by itself, and "Sync now" does not wait for Google.
test(
  'connecting starts the first sync, and a slow one is followed by its status',
  { skip: !url },
  async (t) => {
    const pool = await isolatedPool(url, t);
    const google = fakeGoogle();
    let running = 0;
    let most = 0;
    let open: () => void = () => undefined;
    let gate = Promise.resolve();
    let broken = false;
    const insertEvent: GoogleCalendarClient['insertEvent'] = async (...args) => {
      most = Math.max(most, ++running);
      await gate;
      running--;
      if (broken) throw new GoogleError('Google is down');
      return google.client.insertEvent(...args);
    };
    const plan = (title: string, from: string, to: string) =>
      pool.query(
        `WITH s AS (
         INSERT INTO schedules (title, start_date, end_date, weekday_minutes, rest_day_minutes)
         VALUES ($1, $2, $3, 60, 60) RETURNING id
       )
       INSERT INTO schedule_items (schedule_id, item_date, original_date, target_minutes)
       SELECT s.id, d::date, d::date, 60 FROM s, generate_series($2::date, $3::date, '1 day') d`,
        [`${marker} ${title}`, from, to],
      );
    await plan('First', '7003-01-05', '7003-01-14');
    await withApi(
      pool,
      async (call) => {
        const connect = await call('/api/calendar-sync/connect', { method: 'POST' });
        const state = new URL(String(connect.data['url'])).searchParams.get('state')!;
        await call(`/api/calendar-sync/callback?code=good&state=${state}`);
        const first = await ended(call);
        assert.equal(google.mine().length, 10, 'no Sync now was needed');
        assert.deepEqual(first['lastResult'], { created: 10, updated: 0, removed: 0 });
        assert.ok(most > 1 && most <= 3, `a few calls at a time, not ${most}`);

        await plan('Second', '7003-02-01', '7003-02-05');
        gate = new Promise((resolve) => (open = resolve));
        const started = await call('/api/calendar-sync/sync', { method: 'POST' });
        assert.equal(started.status, 202, 'answered while Google is still busy');
        const during = await call('/api/calendar-sync/status');
        expectResponse(operations, 'GET /api/calendar-sync/status', during);
        assert.equal(during.data['syncing'], true);
        assert.equal(during.data['lastSyncedAt'], first['lastSyncedAt']);
        open();
        const second = await ended(call);
        assert.deepEqual(second['lastResult'], { created: 5, updated: 0, removed: 0 });
        assert.notEqual(second['lastSyncedAt'], first['lastSyncedAt']);

        await plan('Third', '7003-03-01', '7003-03-05');
        broken = true;
        const errors = t.mock.method(console, 'error', () => undefined);
        const failed = await sync(call);
        const lines = errors.mock.calls.map((logged) => String(logged.arguments[0]));
        errors.mock.restore();
        assert.ok(
          lines.some((line) => /"level":"error","event":"calendar-sync-failed"/.test(line)),
          'the daily report counts it',
        );
        assert.equal(failed['lastError'], 'Google is down');
        assert.equal(failed['lastSyncedAt'], second['lastSyncedAt']);
      },
      {
        today: () => today,
        googleCalendarClient: { ...google.client, insertEvent },
        calendarSettings: () => ({
          tokenKey: key,
          config: { clientId: 'id', clientSecret: 'secret', redirectUri: 'https://x.test/cb' },
        }),
        calendarSyncDelayMs: 0,
        scheduleCatchUp: false,
      } as never,
    );
  },
);

// #782: Google stored the event, but its answer never arrived or the API stopped before saving it.
test('a lost insert answer leaves one event and one saved row', { skip: !url }, async (t) => {
  const pool = await isolatedPool(url, t);
  const google = fakeGoogle();
  let lose = true;
  const insertEvent: GoogleCalendarClient['insertEvent'] = async (...args) => {
    const made = await google.client.insertEvent(...args);
    if (lose) throw new GoogleError('Could not reach Google. Try again in a moment');
    return made;
  };
  const saved = async () =>
    (await pool.query<{ id: string }>('SELECT event_id AS id FROM calendar_events')).rows.map(
      (row) => row.id,
    );
  await withApi(
    pool,
    async (call) => {
      await pool.query(
        `WITH s AS (
           INSERT INTO schedules (title, start_date, end_date, weekday_minutes, rest_day_minutes)
           VALUES ($1, '7003-01-05', '7003-01-05', 60, 60) RETURNING id
         )
         INSERT INTO schedule_items (schedule_id, item_date, original_date, target_minutes)
         SELECT id, '7003-01-05', '7003-01-05', 60 FROM s`,
        [`${marker} Lost`],
      );
      const connect = await call('/api/calendar-sync/connect', { method: 'POST' });
      const state = new URL(String(connect.data['url'])).searchParams.get('state')!;
      const errors = t.mock.method(console, 'error', () => undefined);
      await call(`/api/calendar-sync/callback?code=good&state=${state}`);
      assert.match(String((await ended(call))['lastError']), /Could not reach Google/);
      errors.mock.restore();
      const [first] = google.mine();
      assert.ok(first, 'Google has the event');
      assert.deepEqual(await saved(), [], 'and the app does not know it');

      // The day moved in the meantime: the event found again gets the new date.
      lose = false;
      await pool.query(`UPDATE schedule_items SET item_date = '7003-01-06'`);
      assert.equal((await sync(call))['lastError'], null);
      assert.deepEqual(
        google.mine().map(({ id, date }) => [id, date]),
        [[first.id, '7003-01-06']],
      );
      assert.deepEqual(await saved(), [first.id]);

      // Deleted by hand in Google, then moved: a new event under a new id, still only one.
      await google.client.deleteEvent('', '', first.id);
      await pool.query(`UPDATE schedule_items SET item_date = '7003-01-07'`);
      await sync(call);
      const [again, ...others] = google.mine();
      assert.equal(others.length, 0);
      assert.equal(again?.date, '7003-01-07');
      assert.notEqual(again?.id, first.id);
      assert.deepEqual(await saved(), [again?.id]);
    },
    {
      today: () => today,
      googleCalendarClient: { ...google.client, insertEvent },
      calendarSettings: () => ({
        tokenKey: key,
        config: { clientId: 'id', clientSecret: 'secret', redirectUri: 'https://x.test/cb' },
      }),
      calendarSyncDelayMs: 0,
      scheduleCatchUp: false,
    } as never,
  );
});

test(
  'without the server settings the routes say so, and nothing is connected',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    t.after(() => pool.end());
    await withApi(
      pool,
      async (call) => {
        const status = await call('/api/calendar-sync/status');
        assert.equal(status.data['configured'], false);
        const connect = await call('/api/calendar-sync/connect', { method: 'POST' });
        expectResponse(operations, 'POST /api/calendar-sync/connect', connect);
        assert.equal(connect.status, 503);
        assert.match(String(connect.data['error']), /not set up/);
      },
      {
        today: () => today,
        calendarSettings: () => ({ tokenKey: undefined, config: undefined }),
      } as never,
    );
  },
);

async function waitFor(done: () => boolean) {
  for (let i = 0; i < 100 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 20));
}
