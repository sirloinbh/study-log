import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';

import type express from 'express';
import { Client, Pool } from 'pg';

import { runReminder } from '../src/reminders.js';
import type { GoogleCalendarClient } from '../src/standard/google-calendar.js';
import { userPool } from '../src/user-scope.js';
import { isolatedSchema, withApi } from './helpers.js';

const url = process.env['TEST_DATABASE_URL'];
const key = randomBytes(32);

const asHeader: express.RequestHandler = (req, _res, next) => {
  const id = req.headers['x-test-user'];
  (req as { user?: unknown }).user = { id: typeof id === 'string' ? id : 'nobody' };
  next();
};
const as = (id: string) => ({ 'x-test-user': id });

// A Google that hands out one calendar per connection.
const google: GoogleCalendarClient = {
  authUrl: (_config, state) => `https://accounts.example/auth?state=${state}`,
  exchangeCode: async () => 'refresh',
  accessToken: async () => 'access',
  revoke: async () => undefined,
  createCalendar: async () => 'calendar',
  insertEvent: async () => true,
  eventExists: async () => true,
  updateEvent: async () => true,
  deleteEvent: async () => undefined,
};

// #577 stage 3: the Google calendar link and the reminder claims are per user, with a role that row-level security
// applies to. Needs a test DB where this role may create roles.
test('two users keep separate calendar links and reminder claims', { skip: !url }, async (t) => {
  const connection = await isolatedSchema(url, t);
  const schema = new URL(connection).searchParams.get('options')?.match(/search_path=(\w+)/)?.[1];
  const role = `uc_${process.pid}`;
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

  const settings = () => ({
    tokenKey: key,
    config: { clientId: 'id', clientSecret: 'secret', redirectUri: 'https://x.test/cb' },
  });
  const options = {
    auth: asHeader,
    access: { ownerUserId: 'owner', isolated: true },
    googleCalendarClient: google,
    calendarSettings: settings,
    calendarSyncDelayMs: 0,
  };
  await withApi(
    rolePool,
    async (call) => {
      const connect = async (who: string) => {
        const started = await call('/api/calendar-sync/connect', {
          method: 'POST',
          headers: as(who),
        });
        const state = new URL(String(started.data['url'])).searchParams.get('state')!;
        await call(`/api/calendar-sync/callback?code=good&state=${state}`, { headers: as(who) });
      };
      const status = async (who: string) =>
        (await call('/api/calendar-sync/status', { headers: as(who) })).data;

      await connect('user-a');
      assert.equal((await status('user-a'))['connected'], true);
      assert.equal((await status('user-b'))['connected'], false, 'user B sees no link of user A');
      const notConnected = await call('/api/calendar-sync/sync', {
        method: 'POST',
        headers: as('user-b'),
      });
      assert.equal(notConnected.status, 409, 'user B has nothing to sync');
      const forgetOthers = await call('/api/calendar-sync', {
        method: 'DELETE',
        headers: as('user-b'),
      });
      assert.equal(forgetOthers.status, 404, 'user B cannot disconnect user A');

      await connect('user-b');
      assert.equal(
        (await ownerPool.query('SELECT user_id FROM calendar_connection ORDER BY 1')).rows.length,
        2,
      );
      assert.equal(
        (await call('/api/calendar-sync', { method: 'DELETE', headers: as('user-b') })).status,
        204,
      );
      assert.equal((await status('user-a'))['connected'], true, 'user A keeps their link');
      assert.equal((await status('user-b'))['connected'], false);
    },
    options,
  );

  // The daily claim is per user: user B's morning is not "already sent" because user A's was claimed.
  const send = async () => undefined;
  const config = { to: 'a@example.test', from: 'b@example.test' };
  const morning = new Date('2026-12-17T01:00:00Z'); // 10:00 Asia/Seoul
  assert.equal(
    await runReminder(userPool(rolePool, 'user-a'), send, config, morning),
    'nothing-due',
  );
  assert.equal(
    await runReminder(userPool(rolePool, 'user-a'), send, config, morning),
    'already-sent',
  );
  assert.equal(
    await runReminder(userPool(rolePool, 'user-b'), send, config, morning),
    'nothing-due',
  );
  assert.equal((await ownerPool.query('SELECT user_id FROM reminder_sends')).rows.length, 2);
});
