import assert from 'node:assert/strict';
import { test } from 'node:test';

import type express from 'express';
import { Client, Pool } from 'pg';

import { isolatedSchema, withApi } from './helpers.js';

const url = process.env['TEST_DATABASE_URL'];

// The sign-in stand-in: the test names the user in a header, and no header is no session.
const asHeader: express.RequestHandler = (req, res, next) => {
  const id = req.headers['x-test-user'];
  if (typeof id !== 'string') {
    res.status(401).json({ error: 'Sign in required' });
    return;
  }
  (req as { user?: unknown }).user = { id };
  next();
};
const as = (id: string) => ({ 'x-test-user': id });

// #1600: the account center's summary counts only the caller's rows, with the database role that row-level security
// applies to. Needs a test DB where this role may create roles.
test(
  'each user’s summary counts only their own rows, and the service route needs the token',
  { skip: !url },
  async (t) => {
    const connection = await isolatedSchema(url, t);
    const schema = new URL(connection).searchParams.get('options')?.match(/search_path=(\w+)/)?.[1];
    const role = `ms_${process.pid}`;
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
    t.after(async () => {
      await rolePool.end();
      await admin.query(`DROP OWNED BY ${role}`);
      await admin.query(`DROP ROLE ${role}`);
      await admin.end();
    });

    const access = { ownerUserId: 'owner', isolated: true };
    const count = (data: Record<string, unknown>, table: string) =>
      (data['tables'] as { table: string; count: number }[]).find((row) => row.table === table)
        ?.count;
    await withApi(
      rolePool,
      async (call) => {
        assert.equal((await call('/api/me/summary')).status, 401, 'no session, no summary');
        const created = await call('/api/textbooks', {
          method: 'POST',
          headers: as('user-a'),
          body: { title: 'A only' },
        });
        assert.equal(created.status, 201);

        const a = await call('/api/me/summary', { headers: as('user-a') });
        assert.equal(a.status, 200);
        assert.equal(a.data['app'], 'study-log');
        assert.equal(count(a.data, 'textbooks'), 1);
        const b = await call('/api/me/summary', { headers: as('user-b') });
        assert.equal(b.status, 200);
        assert.equal(count(b.data, 'textbooks'), 0, 'user B counts none of user A’s rows');
        assert.equal(b.data['total'], 0);
        assert.equal(JSON.stringify(a.data).includes('A only'), false, 'no row content');

        assert.equal((await call('/internal/users/user-a/summary')).status, 401);
        const wrong = await call('/internal/users/user-a/summary', {
          headers: { authorization: 'Bearer wrong' },
        });
        assert.equal(wrong.status, 401);
        const service = await call('/internal/users/user-a/summary', {
          headers: { authorization: 'Bearer service-secret' },
        });
        assert.equal(service.status, 200);
        assert.equal(count(service.data, 'textbooks'), 1);
        const other = await call('/internal/users/user-b/summary', {
          headers: { authorization: 'Bearer service-secret' },
        });
        assert.equal(count(other.data, 'textbooks'), 0);
      },
      { auth: asHeader, access, meSummaryToken: 'service-secret' },
    );
  },
);
