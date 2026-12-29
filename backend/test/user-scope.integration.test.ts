import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import type express from 'express';
import { Client, Pool } from 'pg';

import { dbIsolated } from '../src/user-scope.js';
import { isolatedSchema, withApi } from './helpers.js';

const url = process.env['TEST_DATABASE_URL'];

// The sign-in stand-in: the test names the user in a header.
const asHeader: express.RequestHandler = (req, _res, next) => {
  const id = req.headers['x-test-user'];
  (req as { user?: unknown }).user = { id: typeof id === 'string' ? id : 'nobody' };
  next();
};
const as = (id: string) => ({ 'x-test-user': id });

let roles = 0;

// A schema of its own with two connections: as a role that row-level security applies to, and as the test DB's role.
async function isolatedRole(t: TestContext) {
  const connection = await isolatedSchema(url!, t);
  const schema = new URL(connection).searchParams.get('options')?.match(/search_path=(\w+)/)?.[1];
  const role = `ul_${process.pid}_${++roles}`;
  const admin = new Client({ connectionString: url });
  await admin.connect();
  await admin.query(`DROP OWNED BY ${role}`).catch(() => undefined);
  await admin.query(`DROP ROLE IF EXISTS ${role}`);
  await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD 'pw' NOSUPERUSER NOBYPASSRLS`);
  await admin.query(`GRANT USAGE ON SCHEMA ${schema}, public TO ${role}`);
  await admin.query(`GRANT ALL ON ALL TABLES IN SCHEMA ${schema} TO ${role}`);
  await admin.query(`GRANT ALL ON ALL SEQUENCES IN SCHEMA ${schema} TO ${role}`);
  const roleUrl = new URL(connection);
  roleUrl.username = role;
  roleUrl.password = 'pw';
  const rolePool = new Pool({ connectionString: roleUrl.toString() });
  const ownerPool = new Pool({ connectionString: connection });
  t.after(async () => {
    await rolePool.end();
    await ownerPool.end();
    await admin.query(`DROP OWNED BY ${role}`);
    await admin.query(`DROP ROLE ${role}`);
    await admin.end();
  });
  return { rolePool, ownerPool };
}

// #577, project-standards#1321 and #1631: with the database role that row-level security applies to, one user
// cannot read, change or export another user's rows. Needs a test DB where this role may create roles.
test(
  'one user cannot reach another user’s rows, and a non-owner is refused while the role skips row-level security',
  { skip: !url },
  async (t) => {
    const { rolePool, ownerPool } = await isolatedRole(t);

    assert.equal(await dbIsolated(rolePool), true);
    assert.equal(await dbIsolated(ownerPool), false);

    // Isolated database: every user is let in and sees only their own rows.
    const access = { ownerUserId: 'owner', isolated: true };
    await withApi(
      rolePool,
      async (call) => {
        const created = await call('/api/textbooks', {
          method: 'POST',
          headers: as('user-a'),
          body: { title: 'A only' },
        });
        assert.equal(created.status, 201);
        const id = (created.data['textbook'] as { id: number }).id;

        const listA = await call('/api/textbooks', { headers: as('user-a') });
        assert.equal((listA.data['textbooks'] as unknown[]).length, 1);
        const listB = await call('/api/textbooks', { headers: as('user-b') });
        assert.deepEqual(listB.data['textbooks'], [], 'user B sees nothing of user A');
        const deleted = await call(`/api/textbooks/${id}`, {
          method: 'DELETE',
          headers: as('user-b'),
        });
        assert.equal(deleted.status, 404, 'user B cannot delete user A’s textbook');
        const stillThere = await call('/api/textbooks', { headers: as('user-a') });
        assert.equal((stillThere.data['textbooks'] as unknown[]).length, 1);

        const exportB = await call('/api/export/all.json', { headers: as('user-b') });
        assert.equal(exportB.status, 200);
        const tables = (exportB.data['tables'] ?? {}) as Record<string, unknown[]>;
        assert.deepEqual(tables['textbooks'], [], 'user B’s file holds none of user A’s rows');
        const exportA = await call('/api/export/all.json', { headers: as('user-a') });
        const aTables = (exportA.data['tables'] ?? {}) as Record<string, unknown[]>;
        assert.equal(aTables['textbooks']?.length, 1);

        // #722: glossary entries and links are per user too.
        const entry = await call('/api/glossary', {
          method: 'POST',
          headers: as('user-a'),
          body: { kind: 'term', title: 'A term' },
        });
        assert.equal(entry.status, 201);
        const entryId = (entry.data['entry'] as { id: number }).id;
        const glossaryB = await call('/api/glossary', { headers: as('user-b') });
        assert.deepEqual(glossaryB.data['entries'], [], 'user B sees none of user A’s entries');
        assert.equal(
          (await call(`/api/glossary/${entryId}`, { headers: as('user-b') })).status,
          404,
        );
        const linkB = await call('/api/glossary', {
          method: 'POST',
          headers: as('user-b'),
          body: { kind: 'term', title: 'B term', relatedIds: [entryId] },
        });
        assert.equal(linkB.status, 400, 'user B cannot link to user A’s entry');
        const optionsB = await call('/api/glossary/options', { headers: as('user-b') });
        assert.deepEqual(optionsB.data['options'], []);
        const deleteB = await call(`/api/glossary/${entryId}`, {
          method: 'DELETE',
          headers: as('user-b'),
        });
        assert.equal(deleteB.status, 404);
        const exportGlossary = await call('/api/export/all.json', { headers: as('user-b') });
        const bTables = (exportGlossary.data['tables'] ?? {}) as Record<string, unknown[]>;
        assert.deepEqual(bTables['glossary_entries'], []);

        // #762: a foreign key does not see row-level security, so each write checks its parent.
        const chapters = await call(`/api/textbooks/${id}/contents`, {
          method: 'POST',
          headers: as('user-a'),
          body: { title: 'Chapter' },
        });
        assert.equal(chapters.status, 201);
        const chapterId = (chapters.data['content'] as { id: number }).id;
        const exercisesPath = `/api/textbooks/${id}/contents/${chapterId}/exercises`;
        const exercise = await call(exercisesPath, {
          method: 'POST',
          headers: as('user-a'),
          body: { number: '1', body: 'A problem' },
        });
        assert.equal(exercise.status, 201);
        const exerciseId = (exercise.data['exercise'] as { id: number }).id;
        const log = { studyDate: '2026-01-05', startTime: '09:00', endTime: '10:00' };
        const logA = await call('/api/study-logs', {
          method: 'POST',
          headers: as('user-a'),
          body: { ...log, textbookId: id, contentId: chapterId, finishedContentIds: [chapterId] },
        });
        assert.equal(logA.status, 201, 'the owner of the textbook saves as before');
        const ownBook = await call('/api/textbooks', {
          method: 'POST',
          headers: as('user-b'),
          body: { title: 'B only' },
        });
        const ownId = (ownBook.data['textbook'] as { id: number }).id;
        const logB = await call('/api/study-logs', {
          method: 'POST',
          headers: as('user-b'),
          body: log,
        });
        assert.equal(logB.status, 201);
        const logBId = (logB.data['studyLog'] as { id: number }).id;
        for (const parents of [
          { textbookId: id },
          { textbookId: id, contentId: chapterId },
          { textbookId: ownId, finishedContentIds: [chapterId] },
        ]) {
          const body = { ...log, ...parents };
          const name = JSON.stringify(parents);
          const create = await call('/api/study-logs', {
            method: 'POST',
            headers: as('user-b'),
            body,
          });
          assert.equal(create.status, 400, name);
          const update = await call(`/api/study-logs/${logBId}`, {
            method: 'PUT',
            headers: as('user-b'),
            body,
          });
          assert.equal(update.status, 400, name);
        }
        const intruder = await call(exercisesPath, {
          method: 'POST',
          headers: as('user-b'),
          body: { number: '2', body: 'B problem' },
        });
        assert.equal(intruder.status, 404);
        const answer = await call(`/api/exercises/${exerciseId}/answer`, {
          method: 'PUT',
          headers: as('user-b'),
          body: { body: 'B answer' },
        });
        assert.equal(answer.status, 404);
        const attempt = await call(`/api/exercises/${exerciseId}/attempts`, {
          method: 'POST',
          headers: as('user-b'),
          body: { result: 'wrong' },
        });
        assert.equal(attempt.status, 404);
        const ownAnswer = await call(`/api/exercises/${exerciseId}/answer`, {
          method: 'PUT',
          headers: as('user-a'),
          body: { body: 'A answer' },
        });
        assert.equal(ownAnswer.status, 200, 'the answer slot is still the owner’s');
        const ownAttempt = await call(`/api/exercises/${exerciseId}/attempts`, {
          method: 'POST',
          headers: as('user-a'),
          body: { result: 'correct' },
        });
        assert.equal(ownAttempt.status, 201);

        for (const path of ['/api/LEVEL', '/api/Level/setup']) {
          assert.equal((await call(path, { headers: as('user-b') })).status, 403, path);
        }
        const level = await call('/api/level', { headers: as('user-b') });
        assert.equal(level.status, 403, 'the single-owner Level module is closed to other users');
      },
      { auth: asHeader, access },
    );

    // A role that skips row-level security: only the owner is let in.
    await withApi(
      ownerPool,
      async (call) => {
        const other = await call('/api/textbooks', { headers: as('user-b') });
        assert.equal(other.status, 403);
        const owner = await call('/api/textbooks', { headers: as('owner') });
        assert.equal(owner.status, 200);
      },
      { auth: asHeader, access: { ownerUserId: 'owner', isolated: false } },
    );
  },
);

// A new table must either hold user data (user_id and a forced policy) or be listed here as shared on purpose.
const sharedTables = new Set([
  'schema_migrations',
  'app_settings',
  'holiday_years',
  'holidays',
  'goal_settings',
  'goal_metrics',
  'level_plans',
  'level_results',
  'plan_revisions',
  'sub_goals',
  'goal_links',
]);

test(
  'every table is either shared on purpose or scoped to a user with a forced policy',
  { skip: !url },
  async (t) => {
    const connection = await isolatedSchema(url, t);
    const pool = new Pool({ connectionString: connection });
    t.after(() => pool.end());
    const { rows } = await pool.query<{
      table: string;
      scoped: boolean;
      forced: boolean;
      policy: boolean;
    }>(
      `SELECT c.relname AS table,
            EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'user_id' AND NOT a.attisdropped) AS scoped,
            c.relforcerowsecurity AS forced,
            EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid) AS policy
       FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = current_schema()::regnamespace`,
    );
    const problems = rows.flatMap((row) =>
      sharedTables.has(row.table)
        ? []
        : row.scoped && row.forced && row.policy
          ? []
          : [
              `${row.table}: no user_id, forced row-level security and policy (add it to 049 or to sharedTables)`,
            ],
    );
    assert.deepEqual(problems, []);
  },
);

test('without OWNER_USER_ID the API refuses to start on a role that skips row-level security', async () => {
  const { accessFromEnv } = await import('../src/user-scope.js');
  const pool = (isolated: boolean) => ({ query: async () => ({ rows: [{ isolated }] }) });
  await assert.rejects(accessFromEnv(pool(false) as never, {}), /OWNER_USER_ID is required/);
  assert.deepEqual(await accessFromEnv(pool(false) as never, { OWNER_USER_ID: 'owner' }), {
    ownerUserId: 'owner',
    isolated: false,
  });
  assert.deepEqual(await accessFromEnv(pool(true) as never, {}), {
    ownerUserId: undefined,
    isolated: true,
  });
});

// #756: the daily catch-up and the running drafts belong to the user who asked.
test(
  'two users each get their own daily catch-up and their own draft',
  { skip: !url },
  async (t) => {
    const { rolePool, ownerPool } = await isolatedRole(t);
    let day = '7004-01-05';
    let finish: () => void = () => undefined;
    const wait = new Promise<void>((resolve) => (finish = resolve));
    let drafts = 0;
    const openDays = async (user: string) =>
      (
        await ownerPool.query<{ date: string }>(
          `SELECT item_date::text AS date FROM schedule_items WHERE user_id = $1 AND completed_on IS NULL`,
          [user],
        )
      ).rows.map((row) => row.date);
    await withApi(
      rolePool,
      async (call) => {
        const get = (user: string) => call('/api/schedules', { headers: as(user) });
        const moved = async (user: string, date: string) => {
          for (let i = 0; i < 100; i++) {
            if ((await openDays(user)).every((open) => open === date)) return;
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
          assert.deepEqual(await openDays(user), [date], `the overdue day of ${user}`);
        };
        for (const user of ['user-a', 'user-b']) {
          await ownerPool.query(
            `WITH s AS (
             INSERT INTO schedules (user_id, title, start_date, end_date, weekday_minutes, rest_day_minutes)
             VALUES ($1, 'Plan', '7004-01-05', '7004-01-05', 60, 60) RETURNING id
           )
           INSERT INTO schedule_items (user_id, schedule_id, item_date, original_date, target_minutes)
           SELECT $1, id, '7004-01-05', '7004-01-05', 60 FROM s`,
            [user],
          );
        }
        day = '7004-01-07';
        await get('user-a');
        await moved('user-a', day);
        assert.deepEqual(await openDays('user-b'), ['7004-01-05'], 'B has not asked yet');
        await get('user-b');
        await moved('user-b', day);
        // The next day, both at the same time.
        day = '7004-01-08';
        await Promise.all([get('user-a'), get('user-b')]);
        await moved('user-a', day);
        await moved('user-b', day);

        const draft = (user: string) =>
          call('/api/retrospectives/monthly/7004-01-01/draft', {
            method: 'POST',
            headers: as(user),
            body: {},
          });
        for (const user of ['user-a', 'user-b']) {
          const log = await call('/api/study-logs', {
            method: 'POST',
            headers: as(user),
            body: {
              studyDate: '7004-01-07',
              startTime: '09:00',
              endTime: '10:00',
              status: 'done',
            },
          });
          assert.equal(log.status, 201);
        }
        const first = draft('user-a');
        for (let i = 0; i < 100 && drafts < 1; i++)
          await new Promise((resolve) => setTimeout(resolve, 20));
        assert.equal((await draft('user-a')).status, 409, 'the same user twice');
        const other = draft('user-b');
        for (let i = 0; i < 100 && drafts < 2; i++)
          await new Promise((resolve) => setTimeout(resolve, 20));
        finish();
        assert.equal((await first).status, 200);
        assert.equal((await other).status, 200, 'another user drafts the same month');
      },
      {
        auth: asHeader,
        access: { ownerUserId: 'user-a', isolated: true },
        today: () => day,
        drafter: async () => {
          drafts++;
          await wait;
          return { body: 'Draft', model: 'test' };
        },
      } as never,
    );
  },
);
