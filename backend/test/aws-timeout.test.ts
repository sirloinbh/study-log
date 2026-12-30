import assert from 'node:assert/strict';
import { type AddressInfo, createServer, type Socket } from 'node:net';
import { test, type TestContext } from 'node:test';

import { S3Client } from '@aws-sdk/client-s3';
import { SESv2Client } from '@aws-sdk/client-sesv2';
import type { Pool } from 'pg';

import { FileStorageError, s3Storage } from '../src/file-storage.js';
import { sesSender } from '../src/reminder-sender.js';
import { startReminderJob } from '../src/reminders.js';
import { withApi } from './helpers.js';

// #780: real AWS clients against a server that takes the connection and never answers.
async function stalledAws(t: TestContext) {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => undefined);
    socket.resume();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    server.close();
  });
  return {
    connections: () => sockets.size,
    config: {
      region: 'ap-northeast-2',
      endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
    },
  };
}

const until = async (done: () => boolean) => {
  for (let i = 0; i < 300 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(done(), 'waited too long');
};

const settings = { bucket: 'files', region: 'ap-northeast-2' };

test('a stalled S3 call ends within its limit and says so', async (t) => {
  const aws = await stalledAws(t);
  const errors = t.mock.method(console, 'error', () => undefined);
  const client = new S3Client({ ...aws.config, forcePathStyle: true });
  const storage = s3Storage(settings, client, { put: 200, other: 200 });
  const started = Date.now();
  for (const call of [
    () => storage.put('k', Buffer.from('x'), 'image/png'),
    () => storage.get('k'),
    () => storage.remove('k'),
    () => storage.list!('exercises/'),
  ])
    await assert.rejects(
      call,
      (error) => error instanceof FileStorageError && /did not answer in time/.test(error.message),
    );
  assert.ok(Date.now() - started < 5_000, `took ${Date.now() - started} ms`);
  assert.equal(errors.mock.callCount(), 4, 'each one is logged');
});

test('a stalled upload frees its slot at the limit, and at once when the person leaves', async (t) => {
  const aws = await stalledAws(t);
  t.mock.method(console, 'error', () => undefined);
  const client = new S3Client({ ...aws.config, forcePathStyle: true });
  const pool = {
    query: async (sql: string) =>
      sql.startsWith('SELECT 1 FROM exercises')
        ? { rows: [{}], rowCount: 1 }
        : { rows: [{ files: 0, bytes: 0 }], rowCount: 1 },
  } as unknown as Pool;
  const form = () => {
    const data = new FormData();
    data.append('role', 'problem');
    data.append('file', new Blob(['%PDF-1.7\n                ']), 'a.pdf');
    return data;
  };
  const headers = { 'x-requested-with': 'study-log' };

  await withApi(
    pool,
    async (call) => {
      const upload = () =>
        call('/api/exercises/1/files', { method: 'POST', form: form(), headers });
      // More uploads than slots, in turn: each finds a free one.
      for (let i = 0; i < 6; i++) {
        const answer = await upload();
        assert.equal(answer.status, 502);
        assert.match(String(answer.data['error']), /did not answer in time/);
      }
    },
    { fileStorage: s3Storage(settings, client, { put: 100, other: 100 }) },
  );

  // One slot is not enough to tell, so all four are taken by people who then leave, long before the limit.
  const before = aws.connections();
  await withApi(
    pool,
    async (call) => {
      const tab = new AbortController();
      const left = Array.from({ length: 4 }, () =>
        call('/api/exercises/1/files', {
          method: 'POST',
          form: form(),
          headers,
          signal: tab.signal,
        }).catch((error: Error) => error.name),
      );
      await until(() => aws.connections() >= before + 4);
      tab.abort();
      assert.deepEqual(await Promise.all(left), Array(4).fill('AbortError'));
      const next = new AbortController();
      const later = call('/api/exercises/1/files', {
        method: 'POST',
        form: form(),
        headers,
        signal: next.signal,
      }).catch((error: Error) => error.name);
      // It reaches the storage instead of being turned away with "Too many uploads".
      await until(() => aws.connections() >= before + 5);
      next.abort();
      assert.equal(await later, 'AbortError');
    },
    { fileStorage: s3Storage(settings, client) },
  );
});

test('leaving during an upload stops the call and is not logged as a storage failure', async (t) => {
  const aws = await stalledAws(t);
  const errors = t.mock.method(console, 'error', () => undefined);
  const client = new S3Client({ ...aws.config, forcePathStyle: true });
  const storage = s3Storage(settings, client);
  const stop = new AbortController();
  const put = storage.put('k', Buffer.from('x'), 'image/png', stop.signal);
  await until(() => aws.connections() > 0);
  stop.abort();
  await assert.rejects(put, /cancelled/);
  assert.equal(errors.mock.callCount(), 0);
});

test('a stalled email ends, and the reminder job runs again', async (t) => {
  const aws = await stalledAws(t);
  // 08:30 in Asia/Seoul, so the job has something to do.
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-23T23:30:00Z') });
  const lines: string[] = [];
  t.mock.method(console, 'error', (line: string) => void lines.push(line));
  let claims = 0;
  const pool = {
    query: async (sql: string) => {
      if (sql.includes('INSERT INTO reminder_sends')) claims++;
      if (sql.includes('reminder_sends')) return { rowCount: 1, rows: [] };
      if (sql.includes('FROM exercise_reviews')) return { rows: [] };
      return {
        rows: [
          { round: 1, dueDate: '2026-11-24', memo: '', textbookTitle: 'Book', contentTitle: null },
        ],
      };
    },
  } as unknown as Pool;
  const send = sesSender('ap-northeast-2', undefined, new SESv2Client(aws.config), 100);
  const stop = startReminderJob(pool, send, { to: 'a@example.com', from: 'b@example.com' }, 20);
  t.after(stop);
  // The job's timer does not keep the process alive on its own; this wait does.
  await until(() => claims >= 2);
  stop();
  assert.match(lines[0]!, /"event":"reminder_failed","error":"TimeoutError"/);
});
