import { meHandler } from '@sirloinbh/auth-client';
import express from 'express';
import type { Pool } from 'pg';
import { types } from 'pg';

import { tools } from './ai-tools.js';
import { calendarRoutes } from './calendar.js';
import {
  calendarName,
  type CalendarSettings,
  calendarSyncHook,
  calendarSyncRoutes,
  settingsFromEnv,
  syncRunner,
} from './calendar-sync.js';
import { readWorkbook } from './coding-goal-xlsx.js';
import { codingGoalRoutes, type WorkbookReader } from './coding-goals/index.js';
import { leetCodeRoutes } from './coding-leetcode.js';
import { codingRoutes } from './coding-problems.js';
import { solvedAcRoutes } from './coding-solvedac.js';
import { contentSearchRoutes } from './content-search.js';
import { refuseCrossSiteWrites } from './cross-site.js';
import { attemptRoutes, exerciseAttemptRoutes } from './exercise-attempts.js';
import { claudeFeedbacker, type Feedbacker } from './exercise-feedback.js';
import { feedbackRoutes } from './exercise-feedback-routes.js';
import { exerciseFileRoutes, fileRoutes } from './exercise-files.js';
import {
  contentExerciseRoutes,
  exerciseRoutes,
  textbookExerciseRoutes,
} from './exercises/index.js';
import { exportRoutes } from './export.js';
import { claudeExtractor, type Extractor } from './extraction.js';
import { type FileStorage, s3Storage } from './file-storage.js';
import { glossaryRoutes } from './glossary.js';
import { dataPortalHolidays, type HolidayFetcher } from './holidays.js';
import {
  claudeKeySentenceFinder,
  type KeySentenceFinder,
  keySentenceRoutes,
} from './key-sentences.js';
import { type LeetCodeClient, leetCodeClient } from './leetcode.js';
import { claudeDrafter, type Drafter } from './retrospective-draft.js';
import { retrospectiveRoutes } from './retrospectives.js';
import { reviewRoutes } from './reviews.js';
import { dailyCatchUp, scheduleRoutes } from './schedules/index.js';
import { type SolvedAcClient, solvedAcClient } from './solvedac.js';
import { setInt8Parser } from './standard/db.js';
import { type GoogleCalendarClient, googleCalendarClient } from './standard/google-calendar.js';
import { appCommit } from './standard/health.js';
import { errorHandler, notFound, requestLog, serviceDate } from './standard/http.js';
import { registerLevelRoutes } from './standard/level.js';
import { registerMeSummary } from './standard/me-summary.js';
import { apiRateLimit } from './standard/rate-limit.js';
import { registerToolRoutes } from './standard/tools.js';
import { settingsHandlers } from './standard/user-settings.js';
import { statsRoutes } from './stats.js';
import { studyGoalRoutes } from './study-goal.js';
import { studyLogRoutes } from './study-logs.js';
import { textbookContentRoutes } from './textbook-contents.js';
import {
  claudeLinkReader,
  type LinkFetcher,
  type LinkReader,
  storeFetcher,
  textbookLinkRoutes,
} from './textbook-link.js';
import { textbookRoutes } from './textbooks.js';
import { claudeTranslator, type Translator } from './translation.js';
import { type Access, scopedPool, toolsAsCaller, userScope } from './user-scope.js';

// DATE columns stay YYYY-MM-DD strings so the service time zone never shifts them.
types.setTypeParser(1082, (value) => value);

// BIGINT ids come back as JS numbers; a value a number cannot hold exactly throws (ADR-0025).
setInt8Parser(types);

export function createApp(
  basePool: Pool,
  options: {
    today?: () => string;
    translator?: Translator;
    drafter?: Drafter;
    // Reads a store page and the book details out of it (#482); stand-ins in tests.
    linkFetcher?: LinkFetcher;
    linkReader?: LinkReader;
    extractor?: Extractor;
    // Picks the important sentences of a textbook section (#552); a stand-in in tests.
    keySentenceFinder?: KeySentenceFinder;
    feedbacker?: Feedbacker;
    holidayFetcher?: HolidayFetcher;
    fileStorage?: FileStorage;
    requestsPerMinute?: number;
    auth?: express.RequestHandler | undefined;
    // Who may use the API while the database does not keep users apart (#577); see user-scope.ts. Unset: everyone.
    access?: Access | undefined;
    // Off in the schedule tests, which move the days at moments of their own (#270).
    scheduleCatchUp?: boolean;
    toolsPublicKey?: string | undefined;
    // The token shared-auth sends to read a user's summary (#1600). None: only the signed-in route exists.
    meSummaryToken?: string | undefined;
    solvedAcClient?: SolvedAcClient;
    // The solved.ac account to import from (SOLVEDAC_HANDLE) (#369).
    solvedAcHandle?: string;
    leetCodeClient?: LeetCodeClient;
    // The LeetCode account to import from (LEETCODE_USERNAME) (#370).
    leetCodeUsername?: string;
    // Reads the Excel file of a goal list (#425); a stand-in in tests.
    workbookReader?: WorkbookReader;
    // Google Calendar sync (#366): a stand-in client in tests, the settings (else read from the env),
    // and how long a change waits before it syncs.
    googleCalendarClient?: GoogleCalendarClient;
    calendarSettings?: () => CalendarSettings;
    calendarSyncDelayMs?: number;
  } = {},
) {
  // With the sign-in on, every request's queries run as the signed-in user (#577). Jobs started outside the app
  // and a local run without sign-in use the plain pool.
  const pool = options.auth ? scopedPool(basePool) : basePool;
  const fileStorage = options.fileStorage ?? s3Storage();
  const today = options.today ?? (() => serviceDate());
  const app = express();
  app.disable('x-powered-by');
  // First, so every later log line (the Claude usage lines too, #248) can carry the request ID.
  app.use(requestLog);
  // Before the body parser, so refused requests cost as little as possible.
  apiRateLimit(
    app,
    options.requestsPerMinute === undefined ? {} : { limitPerMinute: options.requestsPerMinute },
  );
  // Before the body parser too: a request from another site's page is refused at once (#333).
  app.use('/api', refuseCrossSiteWrites);
  // A whole chapter of reviewed problems or answers (#30) can be larger than other requests.
  app.use(
    [
      '/api/textbooks/:textbookId/contents/:contentId/exercises/bulk',
      '/api/textbooks/:textbookId/contents/:contentId/exercises/answers',
    ],
    express.json({ limit: '2mb' }),
  );
  app.use(express.json({ limit: '256kb' }));
  // #221: the shared sign-in guards every /api route except /api/health, before any route registers.
  if (options.auth) {
    app.use('/api', options.auth);
    app.use('/api', userScope(options.access));
  }
  app.get('/api/me', meHandler);
  // #366: a change to schedules, reviews or study logs (which create reviews) syncs the Google calendar.
  const calendarClient = options.googleCalendarClient ?? googleCalendarClient({ calendarName });
  const calendarSettings = options.calendarSettings ?? (() => settingsFromEnv());
  const calendarRunner = syncRunner(
    pool,
    calendarClient,
    calendarSettings,
    today,
    options.calendarSyncDelayMs,
  );
  app.use(
    [
      '/api/schedules',
      '/api/reviews',
      '/api/study-logs',
      '/api/exercises',
      '/api/exercise-attempts',
    ],
    calendarSyncHook(pool, calendarRunner),
  );
  app.use(
    '/api/calendar-sync',
    calendarSyncRoutes(pool, calendarClient, calendarSettings, calendarRunner),
  );
  // Moves overdue schedule days once a day, after the first schedule response, so no read writes (#270).
  if (options.scheduleCatchUp !== false) app.use('/api/schedules', dailyCatchUp(pool, today));
  app.get('/api/health', async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true, service: 'study-log', today: today(), commit: appCommit() });
  });
  // Before the study log routes, where 'calendar' would be read as a log id.
  app.use('/api/study-logs/calendar', calendarRoutes(pool, today));
  app.use('/api/study-logs', studyLogRoutes(pool));
  app.use('/api/reviews', reviewRoutes(pool, today));
  app.use('/api/export', exportRoutes(pool, today));
  app.use(
    '/api/coding/solvedac',
    solvedAcRoutes(
      pool,
      options.solvedAcClient ?? solvedAcClient(),
      () => options.solvedAcHandle ?? process.env['SOLVEDAC_HANDLE'],
    ),
  );
  app.use(
    '/api/coding/leetcode',
    leetCodeRoutes(
      pool,
      options.leetCodeClient ?? leetCodeClient(),
      () => options.leetCodeUsername ?? process.env['LEETCODE_USERNAME'],
    ),
  );
  // Before '/api/coding', where 'goals' would be read as a problem route.
  app.use(
    '/api/coding/goals',
    codingGoalRoutes(pool, options.workbookReader ?? readWorkbook, today),
  );
  app.use('/api/coding', codingRoutes(pool, today));
  app.use('/api/search', contentSearchRoutes(pool));
  // Before the stats routes, so '/goal' is not looked up there.
  app.use('/api/stats/goal', studyGoalRoutes(pool, today));
  app.use('/api/stats', statsRoutes(pool, today));
  app.use(
    '/api/retrospectives',
    retrospectiveRoutes(pool, today, options.drafter ?? claudeDrafter()),
  );
  app.use(
    '/api/schedules',
    scheduleRoutes(pool, today, options.holidayFetcher ?? dataPortalHolidays()),
  );
  app.use(
    '/api/textbooks/:textbookId/contents/:contentId/exercises',
    contentExerciseRoutes(pool, options.extractor ?? claudeExtractor()),
  );
  app.use(
    '/api/textbooks/:textbookId/contents/:contentId/key-sentences',
    keySentenceRoutes(pool, options.keySentenceFinder ?? claudeKeySentenceFinder()),
  );
  app.use('/api/textbooks/:textbookId/contents', textbookContentRoutes(pool, fileStorage));
  app.use('/api/textbooks/:textbookId/exercises', textbookExerciseRoutes(pool));
  app.use('/api/exercises/:id/attempts', exerciseAttemptRoutes(pool, today));
  app.use('/api/exercise-attempts', attemptRoutes(pool));
  app.use('/api/exercise-attempts', feedbackRoutes(pool, options.feedbacker ?? claudeFeedbacker()));
  app.use('/api/exercises/:id/files', exerciseFileRoutes(pool, fileStorage));
  app.use('/api/exercise-files', fileRoutes(pool, fileStorage));
  app.use(
    '/api/exercises',
    exerciseRoutes(pool, options.translator ?? claudeTranslator(), fileStorage),
  );
  // Before the textbook routes, so 'from-link' is not read as an id.
  app.use(
    '/api/textbooks/from-link',
    textbookLinkRoutes(
      options.linkFetcher ?? storeFetcher(),
      options.linkReader ?? claudeLinkReader(),
    ),
  );
  app.use('/api/textbooks', textbookRoutes(pool, fileStorage));
  app.use('/api/glossary', glossaryRoutes(pool, today));
  // #1327: per-user time zone, weight unit and currency; `saved: false` tells the first-run guide to show.
  const settings = settingsHandlers(pool);
  app.get('/api/settings', settings.get);
  app.put('/api/settings', settings.put);
  // #711: shared-ai calls the AI tools here with a signed token. Outside /api, so the proxy never reaches it.
  registerToolRoutes(app, {
    app: 'study-log',
    // With the sign-in on, a tool call runs as the user its signed token names (#577).
    tools: options.auth ? toolsAsCaller(tools, options.access) : tools,
    pool,
    publicKey: options.toolsPublicKey,
    requireBinding: true,
  });
  // #533: the Level menu (central module, project-standards#1268).
  registerLevelRoutes(app, pool);
  // #1600: what the account center shows for "my apps": counts and last activity of the user's records, no content.
  registerMeSummary(app, {
    app: 'study-log',
    pool,
    tables: [
      ['study_logs', 'updated_at'],
      ['textbooks', 'updated_at'],
      ['exercises', 'updated_at'],
      ['exercise_attempts', 'created_at'],
      ['coding_problems', 'updated_at'],
      ['retrospectives', 'updated_at'],
      ['reviews', 'updated_at'],
      ['schedules', 'updated_at'],
      ['glossary_entries', 'updated_at'],
    ],
    serviceToken: options.meSummaryToken,
  });
  app.use('/api', notFound);
  app.use(errorHandler);
  return app;
}
