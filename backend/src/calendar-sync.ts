import {
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
  Router,
} from 'express';
import type { Pool } from 'pg';

import { auditChange } from './audit-log.js';
import { logError } from './log-error.js';
import { catchUp } from './schedules/index.js';
import { inTransaction } from './sql.js';
import {
  checkState,
  decryptToken,
  encryptToken,
  makeState,
  parseKey,
} from './standard/calendar-crypto.js';
import {
  eventIdFor,
  type Mapped as MappedOf,
  planSync,
  type Wanted as WantedOf,
} from './standard/calendar-sync-plan.js';
import {
  type CalendarEvent,
  type GoogleCalendarClient,
  type GoogleConfig,
  GoogleError,
} from './standard/google-calendar.js';
import { HttpError } from './standard/http.js';
import { currentUserId, runAsUser } from './user-scope.js';

// One-way sync of schedule items and review due dates to a "Study log" Google calendar (#366).
// Nothing is read back from Google. Rather than hooking every place that changes an item or a
// review, each sync compares what the app holds now with the events it made before and fixes the
// difference, so a missed trigger is repaired by the next one.
export const calendarName = 'Study log';

// What becomes an event. The names are part of the event ids and are saved in calendar_events, so they never change.
type Source = 'schedule_item' | 'review' | 'exercise_review';
type Wanted = WantedOf<Source>;
type Mapped = MappedOf<Source>;

export type CalendarSettings = {
  config: GoogleConfig | undefined;
  tokenKey: Buffer | undefined;
};

// Read per request, so the values can be set after start.
export function settingsFromEnv(env: NodeJS.ProcessEnv = process.env): CalendarSettings {
  const { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret, GOOGLE_REDIRECT_URI: redirect } = env;
  const tokenKey = parseKey(env['CALENDAR_TOKEN_KEY']);
  return {
    tokenKey,
    config:
      id && secret && redirect && tokenKey
        ? { clientId: id, clientSecret: secret, redirectUri: redirect }
        : undefined,
  };
}

const minutesText = (minutes: number) =>
  minutes >= 60
    ? `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`
    : `${minutes} min`;

// Open schedule items from today on, every open review round and every exercise review. Only titles and dates go to
// Google, never memos or answers.
export async function wantedEvents(pool: Pool, today: string): Promise<Wanted[]> {
  const items = await pool.query<{ id: number; date: string; minutes: number; title: string }>(
    `SELECT i.id, i.item_date AS date, i.target_minutes AS minutes, s.title
     FROM schedule_items i JOIN schedules s ON s.id = i.schedule_id
     WHERE i.completed_on IS NULL AND i.item_date >= $1::date`,
    [today],
  );
  const reviews = await pool.query<{ id: number; date: string; round: number; title: string }>(
    `SELECT r.id, r.due_date AS date, r.round,
       COALESCE(c.title, t.title, 'Study of ' || l.study_date::text) AS title
     FROM reviews r
     JOIN study_logs l ON l.id = r.study_log_id
     LEFT JOIN textbooks t ON t.id = l.textbook_id
     LEFT JOIN textbook_contents c ON c.id = l.content_id
     WHERE r.completed_on IS NULL`,
  );
  // The exercises I got wrong (#403): the exercise id stands for its one open review. The body text
  // stays here; only the textbook, chapter and number go to Google.
  const exercises = await pool.query<{
    id: number;
    date: string;
    step: number;
    number: string;
    textbook: string;
    chapter: string;
  }>(
    `SELECT e.id, r.due_date AS date, r.step, e.number, t.title AS textbook, c.title AS chapter
     FROM exercise_reviews r
     JOIN exercises e ON e.id = r.exercise_id
     JOIN textbooks t ON t.id = e.textbook_id
     JOIN textbook_contents c ON c.id = e.content_id`,
  );
  return [
    ...items.rows.map((row) => ({
      source: 'schedule_item' as const,
      sourceId: row.id,
      date: row.date,
      summary: `${row.title} (${minutesText(row.minutes)})`,
    })),
    ...reviews.rows.map((row) => ({
      source: 'review' as const,
      sourceId: row.id,
      date: row.date,
      summary: `Review ${row.round}/5: ${row.title}`,
    })),
    ...exercises.rows.map((row) => ({
      source: 'exercise_review' as const,
      sourceId: row.id,
      date: row.date,
      summary: `Exercise review ${row.step}/4: ${row.textbook}, ${row.chapter}${
        row.number ? ` #${row.number}` : ''
      }`,
    })),
  ];
}

const describe = (item: Wanted): CalendarEvent => ({
  summary: item.summary,
  date: item.date,
  description: {
    schedule_item: 'Planned study time from the study log app',
    review: 'Review round from the study log app',
    exercise_review: 'Review of an exercise I got wrong, from the study log app',
  }[item.source],
});

type Connection = { refreshTokenEnc: string; calendarId: string };

const loadConnection = async (pool: Pool) =>
  (
    await pool.query<Connection>(
      `SELECT refresh_token_enc AS "refreshTokenEnc", calendar_id AS "calendarId"
       FROM calendar_connection WHERE id = 1`,
    )
  ).rows[0];

export type SyncResult = { created: number; updated: number; removed: number };

async function recordOutcome(pool: Pool, error: string | null) {
  await pool.query(
    `UPDATE calendar_connection SET last_error = $1,
       last_synced_at = CASE WHEN $1::text IS NULL THEN now() ELSE last_synced_at END WHERE id = 1`,
    [error],
  );
}

// Google calls at a time. Google allows 600 a minute for one person, so not many more.
const googleCalls = 3;

// Runs `work` for every item, a few at a time. After a failure no new item starts, and it rejects only once the
// running ones have ended, so each event Google accepted is saved before the next sync compares.
export async function eachOf<T>(items: T[], work: (item: T) => Promise<void>, limit = googleCalls) {
  const waiting = [...items];
  const failures: unknown[] = [];
  const worker = async () => {
    while (waiting.length > 0 && failures.length === 0) {
      try {
        await work(waiting.shift()!);
      } catch (error) {
        failures.push(error);
      }
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  if (failures.length > 0) throw failures[0];
}

// How many events of one item may have been deleted in Google before the sync gives up on it.
const maxGenerations = 100;

// Makes the event of an item that has none saved, and returns its id. When Google already has the id, either an earlier
// insert went through and its answer was lost, so that event is brought up to date, or the event was deleted, so the
// next id is tried (#782).
export async function createEvent(
  client: Pick<GoogleCalendarClient, 'insertEvent' | 'eventExists' | 'updateEvent'>,
  access: string,
  calendarId: string,
  item: Wanted,
): Promise<string> {
  const event = describe(item);
  for (let generation = 0; generation < maxGenerations; generation++) {
    const id = eventIdFor(calendarId, item, generation);
    if (await client.insertEvent(access, calendarId, id, event)) return id;
    if (
      (await client.eventExists(access, calendarId, id)) &&
      (await client.updateEvent(access, calendarId, id, event))
    )
      return id;
  }
  throw new GoogleError('Google did not accept a new event');
}

// Makes the calendar match the app. Each event is saved as soon as Google accepts it, so a failure
// part-way keeps the progress. Returns undefined when nothing is connected.
export async function syncNow(
  pool: Pool,
  client: GoogleCalendarClient,
  settings: CalendarSettings,
  today: string,
): Promise<SyncResult | undefined> {
  const connection = await loadConnection(pool);
  if (!connection) return undefined;
  const { config, tokenKey } = settings;
  if (!config || !tokenKey) throw new GoogleError('Google sync is not set up on the server');
  try {
    // First: `wantedEvents` leaves out open days before today, so an overdue day not yet moved to today
    // would lose its event (#754, rule section 4 of schedule-rules.md).
    await catchUp(pool, today);
    const refresh = decryptToken(connection.refreshTokenEnc, tokenKey);
    const access = await client.accessToken(config, refresh);
    const { rows } = await pool.query<Mapped>(
      `SELECT source, source_id AS "sourceId", event_id AS "eventId", event_date AS date, summary
       FROM calendar_events`,
    );
    const plan = planSync(await wantedEvents(pool, today), rows);
    const result: SyncResult = { created: 0, updated: 0, removed: 0 };
    const save = (item: Wanted, eventId: string) =>
      pool.query(
        `INSERT INTO calendar_events (source, source_id, event_id, event_date, summary)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id, source, source_id) DO UPDATE
           SET event_id = $3, event_date = $4, summary = $5`,
        [item.source, item.sourceId, eventId, item.date, item.summary],
      );
    await eachOf(plan.remove, async (item) => {
      await client.deleteEvent(access, connection.calendarId, item.eventId);
      await pool.query('DELETE FROM calendar_events WHERE source = $1 AND source_id = $2', [
        item.source,
        item.sourceId,
      ]);
      result.removed++;
    });
    await eachOf(plan.update, async (item) => {
      if (await client.updateEvent(access, connection.calendarId, item.eventId, describe(item))) {
        await save(item, item.eventId);
        result.updated++;
      } else {
        // Deleted by hand in Google: make it again.
        await save(item, await createEvent(client, access, connection.calendarId, item));
        result.created++;
      }
    });
    await eachOf(plan.create, async (item) => {
      await save(item, await createEvent(client, access, connection.calendarId, item));
      result.created++;
    });
    await recordOutcome(pool, null);
    return result;
  } catch (error) {
    // The message is shown on the settings page; a failure that is not Google's stays generic.
    const message = error instanceof GoogleError ? error.message : 'The sync failed unexpectedly';
    await recordOutcome(pool, message).catch(() => undefined);
    throw error;
  }
}

// Runs syncs one at a time, so two runs never create the same event twice. A trigger waits a moment
// first, so one request's several changes (and the daily day move) become one sync.
export function syncRunner(
  pool: Pool,
  client: GoogleCalendarClient,
  settings: () => CalendarSettings,
  today: () => string,
  delayMs = 1500,
) {
  // One queue and one debounce timer per user: a sync is that user's, and two users never share a wait.
  type UserQueue = {
    chain: Promise<unknown>;
    pending: number;
    timer?: NodeJS.Timeout | undefined;
    lastResult?: SyncResult | undefined;
  };
  const queues = new Map<string, UserQueue>();
  const queueOf = (userId: string) => {
    let queue = queues.get(userId);
    if (!queue) queues.set(userId, (queue = { chain: Promise.resolve(), pending: 0 }));
    return queue;
  };
  // Runs `work` as the user who asked (a request's user, or none in a local run), whenever it runs.
  const asCaller = <T>(userId: string | undefined, work: () => Promise<T>) =>
    userId === undefined ? work() : runAsUser(userId, work);
  // Runs after the syncs already queued for this user. A failure is already recorded for the settings page; the log
  // gets the reason, never a token.
  const start = () => {
    const userId = currentUserId();
    const queue = queueOf(userId ?? '');
    queue.pending++;
    queue.chain = queue.chain
      .then(() => asCaller(userId, () => syncNow(pool, client, settings(), today())))
      .then((result) => {
        queue.lastResult = result;
      })
      .catch((error: unknown) =>
        logError('calendar-sync-failed', {
          reason: error instanceof GoogleError ? error.message : 'unexpected',
        }),
      )
      .finally(() => queue.pending--);
  };
  return {
    start,
    // How the syncs of the user asking stand.
    state() {
      const queue = queues.get(currentUserId() ?? '');
      return {
        syncing: queue !== undefined && (queue.timer !== undefined || queue.pending > 0),
        lastResult: queue?.lastResult ?? null,
      };
    },
    trigger() {
      const userId = currentUserId();
      const queue = queueOf(userId ?? '');
      if (queue.timer) return;
      queue.timer = setTimeout(() => {
        queue.timer = undefined;
        void asCaller(userId, () => Promise.resolve(start()));
      }, delayMs);
      queue.timer.unref();
    },
    // For tests: resolves when no sync is waiting or running.
    async idle() {
      while ([...queues.values()].some((queue) => queue.timer || queue.pending > 0))
        await new Promise((resolve) => setTimeout(resolve, 5));
    },
  };
}

const quietMs = 10 * 60 * 1000;

// Mounted before the routes whose changes show up in the calendar. A change that went through starts
// a sync; reading the schedules does too (it moves overdue days), but at most every ten minutes.
export function calendarSyncHook(
  pool: Pool,
  runner: ReturnType<typeof syncRunner>,
): RequestHandler {
  const lastRead = new Map<string, number>();
  return (req: Request, res: Response, next: NextFunction) => {
    // The user is taken now: when the response finishes, the request's context may be gone.
    const userId = currentUserId();
    const afterResponse = () => {
      if (res.statusCode >= 400) return;
      const who = userId ?? '';
      if (req.method === 'GET') {
        if (
          !req.baseUrl.startsWith('/api/schedules') ||
          Date.now() - (lastRead.get(who) ?? 0) < quietMs
        )
          return;
        lastRead.set(who, Date.now());
      }
      Promise.resolve()
        .then(() => pool.query('SELECT 1 FROM calendar_connection WHERE id = 1'))
        .then(({ rowCount }) => rowCount && runner.trigger())
        .catch(() => undefined);
    };
    res.on('finish', () =>
      userId === undefined
        ? afterResponse()
        : void runAsUser(userId, () => Promise.resolve(afterResponse())),
    );
    next();
  };
}

// /api/calendar-sync (#366).
export function calendarSyncRoutes(
  pool: Pool,
  client: GoogleCalendarClient,
  settings: () => CalendarSettings,
  runner: ReturnType<typeof syncRunner>,
) {
  const router = Router();
  const configured = () => {
    const { config, tokenKey } = settings();
    if (!config || !tokenKey)
      throw new HttpError(
        503,
        'Google sync is not set up on the server (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI, CALENDAR_TOKEN_KEY)',
      );
    return { config, tokenKey };
  };

  router.get('/status', async (_req, res) => {
    // Read before the row: a sync that is over by now has already saved its outcome there.
    const state = runner.state();
    const { rows } = await pool.query<{
      calendarId: string;
      connectedAt: string;
      lastSyncedAt: string | null;
      lastError: string | null;
      events: number;
    }>(
      `SELECT c.calendar_id AS "calendarId", c.connected_at AS "connectedAt",
         c.last_synced_at AS "lastSyncedAt", c.last_error AS "lastError",
         (SELECT count(*)::int FROM calendar_events) AS events
       FROM calendar_connection c WHERE c.id = 1`,
    );
    const row = rows[0];
    res.json({
      configured: Boolean(settings().config),
      connected: Boolean(row),
      calendarName,
      connectedAt: row?.connectedAt ?? null,
      lastSyncedAt: row?.lastSyncedAt ?? null,
      lastError: row?.lastError ?? null,
      events: row?.events ?? 0,
      ...state,
    });
  });

  // The user the sign-in state is made for; empty in a local run without sign-in.
  const stateUser = () => currentUserId() ?? '';

  // The address of Google's sign-in page. The browser goes there and Google sends it back to /callback.
  router.post('/connect', (_req, res) => {
    const { config, tokenKey } = configured();
    res.json({ url: client.authUrl(config, makeState(tokenKey, stateUser())) });
  });

  // Where Google sends the browser back to: saves the long-term access and makes the calendar.
  router.get('/callback', async (req, res) => {
    const { config, tokenKey } = configured();
    const back = (result: string) => res.redirect(`/settings?calendar=${result}`);
    const { code, state, error } = req.query;
    if (error || typeof code !== 'string' || typeof state !== 'string') return back('declined');
    if (!checkState(state, tokenKey, stateUser())) return back('failed');
    try {
      const refresh = await client.exchangeCode(config, code);
      const calendarId = await client.createCalendar(
        await client.accessToken(config, refresh),
        calendarName,
      );
      await inTransaction(pool, async (db) => {
        await db.query('DELETE FROM calendar_events');
        await db.query(
          `INSERT INTO calendar_connection (id, refresh_token_enc, calendar_id)
           VALUES (1, $1, $2)
           ON CONFLICT (user_id) DO UPDATE SET refresh_token_enc = $1, calendar_id = $2,
             connected_at = now(), last_synced_at = NULL, last_error = NULL`,
          [encryptToken(refresh, tokenKey), calendarId],
        );
        await auditChange(req, res, db, 'create', 'calendar_connection', 1, {});
      });
    } catch {
      return back('failed');
    }
    // The first sync, so the calendar fills without another action (#781).
    runner.trigger();
    back('connected');
  });

  // Starts a sync and answers at once: a long schedule takes longer than the browser waits (#781).
  router.post('/sync', async (_req, res) => {
    configured();
    if (!(await loadConnection(pool))) throw new HttpError(409, 'Google Calendar is not connected');
    runner.start();
    res.status(202).json({ syncing: true });
  });

  // Forgets the connection and revokes the access. The "Study log" calendar and its events stay in
  // Google, since they are the person's to delete.
  router.delete('/', async (req, res) => {
    const connection = await loadConnection(pool);
    if (!connection) throw new HttpError(404, 'Google Calendar is not connected');
    const { tokenKey } = settings();
    if (tokenKey) {
      try {
        await client.revoke(decryptToken(connection.refreshTokenEnc, tokenKey));
      } catch {
        // Revoking is best effort.
      }
    }
    await inTransaction(pool, async (db) => {
      await db.query('DELETE FROM calendar_events');
      await db.query('DELETE FROM calendar_connection WHERE id = 1');
      await auditChange(req, res, db, 'delete', 'calendar_connection', 1, {});
    });
    res.status(204).end();
  });

  return router;
}
