import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { test } from 'node:test';

import { Pool } from 'pg';

import { createApp } from '../src/app.js';

// #551: the AI assistant appends text to a study log memo or an exercise attempt note. It never
// overwrites, refuses text past the column limit, and leaves one audit row per call.
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const owner = `owner-${randomUUID()}`;
function token(scope: string, tool: string) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'EdDSA', typ: 'JWT' })}.${b64({ iss: 'shared-ai', aud: 'study-log', sub: owner, client: 'stdio', scope, tool, jti: randomUUID(), iat: now, exp: now + 60 })}`;
  return `${body}.${sign(null, Buffer.from(body), privateKey).toString('base64url')}`;
}

test(
  'AI tools append to a study log memo and an attempt note',
  { skip: !process.env['TEST_DATABASE_URL'] },
  async () => {
    const pool = new Pool({ connectionString: process.env['TEST_DATABASE_URL'] });
    const toolsPublicKey = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const server = createApp(pool, { toolsPublicKey }).listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const call = (name: string, body: unknown, scope = 'study-log:write') =>
      fetch(`http://127.0.0.1:${address.port}/internal/tools/${name}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token(scope, name)}`,
        },
        body: JSON.stringify(body),
      });
    const marker = `AI-${randomUUID()}`;
    const log = await pool.query<{ id: number }>(
      "INSERT INTO study_logs (study_date, start_time, end_time, duration_minutes, memo) VALUES ('2040-05-01', '09:00', '10:00', 60, '') RETURNING id",
    );
    const book = await pool.query<{ id: number }>(
      'INSERT INTO textbooks (title) VALUES ($1) RETURNING id',
      [marker],
    );
    const chapter = await pool.query<{ id: number }>(
      `INSERT INTO textbook_contents (textbook_id, parent_id, position, number, title)
       VALUES ($1, NULL, 0, '1', 'Vectors') RETURNING id`,
      [book.rows[0]!.id],
    );
    const exercise = await pool.query<{ id: number }>(
      `INSERT INTO exercises (textbook_id, content_id, number, body) VALUES ($1, $2, '1', 'x') RETURNING id`,
      [book.rows[0]!.id, chapter.rows[0]!.id],
    );
    const attempt = await pool.query<{ id: number }>(
      `INSERT INTO exercise_attempts (exercise_id, attempt_date, result, note)
       VALUES ($1, '2040-05-01', 'wrong', 'mine') RETURNING id`,
      [exercise.rows[0]!.id],
    );
    const problem = await pool.query<{ id: number }>(
      `INSERT INTO coding_problems (site, problem_key, title, memo)
       VALUES ('other', $1, 'AI memo problem', 'my approach') RETURNING id`,
      [marker],
    );
    const problemId = Number(problem.rows[0]!.id);
    const problemMemo = async () =>
      (
        await pool.query<{ memo: string; fresh: boolean }>(
          "SELECT memo, updated_at > now() - interval '1 minute' AS fresh FROM coding_problems WHERE id = $1",
          [problemId],
        )
      ).rows[0];
    const logId = Number(log.rows[0]!.id);
    const attemptId = Number(attempt.rows[0]!.id);
    const memo = async () =>
      (await pool.query<{ memo: string }>('SELECT memo FROM study_logs WHERE id = $1', [logId]))
        .rows[0]!.memo;
    const note = async () =>
      (
        await pool.query<{ note: string }>('SELECT note FROM exercise_attempts WHERE id = $1', [
          attemptId,
        ])
      ).rows[0]!.note;
    try {
      // The first append goes into an empty memo with no leading blank lines; the next one is
      // added after a blank line; nothing is overwritten.
      const read = async () => {
        const answer = await fetch(`http://127.0.0.1:${address.port}/api/study-logs/${logId}`);
        return ((await answer.json()) as { studyLog: { version: string } }).studyLog;
      };
      const beforeAppend = await read();
      const first = await call('append_study_log_memo', { studyLogId: logId, text: ' First ' });
      assert.equal(first.status, 200);
      // #768: a form opened before the append cannot write the memo without it.
      const stale = await fetch(`http://127.0.0.1:${address.port}/api/study-logs/${logId}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...beforeAppend, memo: 'typed before' }),
      });
      assert.equal(stale.status, 409);
      assert.equal(await memo(), 'First');
      assert.deepEqual(((await first.json()) as { result: unknown }).result, {
        studyLogId: logId,
        addedCharacters: 5,
        memoLength: 5,
      });
      assert.equal(
        (await call('append_study_log_memo', { studyLogId: logId, text: 'Second' })).status,
        200,
      );
      assert.equal(await memo(), 'First\n\nSecond');

      // Validation and refusals leave the memo as it was.
      for (const body of [
        { studyLogId: logId, text: '   ' },
        { studyLogId: 0, text: 'x' },
        { studyLogId: logId, text: 'x'.repeat(50001) },
        { studyLogId: logId },
      ]) {
        assert.equal((await call('append_study_log_memo', body)).status, 400);
      }
      assert.equal(
        (await call('append_study_log_memo', { studyLogId: logId, text: 'x' }, 'study-log:read'))
          .status,
        403,
      );
      assert.equal(
        (await call('append_study_log_memo', { studyLogId: 2147483000, text: 'x' })).status,
        404,
      );
      // 13 characters are there; this append would end at 50,001.
      const over = await call('append_study_log_memo', {
        studyLogId: logId,
        text: 'y'.repeat(49987),
      });
      assert.equal(over.status, 400);
      assert.match(((await over.json()) as { error: string }).error, /nothing was saved/);
      assert.equal(await memo(), 'First\n\nSecond');
      // Exactly the limit is allowed.
      assert.equal(
        (await call('append_study_log_memo', { studyLogId: logId, text: 'y'.repeat(49985) }))
          .status,
        200,
      );
      assert.equal((await memo()).length, 50000);

      // The attempt note has a 2,000 character limit.
      assert.equal(
        (await call('append_exercise_attempt_note', { attemptId, text: 'Hint' })).status,
        200,
      );
      assert.equal(await note(), 'mine\n\nHint');
      const tooLong = await call('append_exercise_attempt_note', {
        attemptId,
        text: 'z'.repeat(1990),
      });
      assert.equal(tooLong.status, 400);
      assert.equal(await note(), 'mine\n\nHint');
      assert.equal(
        (await call('append_exercise_attempt_note', { attemptId: 2147483000, text: 'z' })).status,
        404,
      );

      // #687: the read tools find the ids by site and number, or by textbook and exercise number.
      const found = await call(
        'find_coding_problems',
        { site: 'other', number: marker },
        'study-log:read',
      );
      assert.equal(found.status, 200);
      assert.deepEqual(((await found.json()) as { result: unknown }).result, [
        {
          id: problemId,
          site: 'other',
          number: marker,
          title: 'AI memo problem',
          memo: 'my approach',
        },
      ]);
      const byTitle = await call(
        'find_coding_problems',
        { title: 'ai memo PROB', site: 'baekjoon' },
        'study-log:read',
      );
      assert.deepEqual(((await byTitle.json()) as { result: unknown }).result, []);
      const attempts = await call(
        'find_exercise_attempts',
        { textbook: marker.toLowerCase(), exerciseNumber: '1' },
        'study-log:read',
      );
      assert.equal(attempts.status, 200);
      const list = ((await attempts.json()) as { result: Record<string, unknown>[] }).result;
      assert.equal(list.length, 1);
      assert.deepEqual(list[0], {
        id: attemptId,
        textbook: marker,
        chapter: 'Vectors',
        exerciseNumber: '1',
        date: '2040-05-01',
        result: 'wrong',
        note: 'mine\n\nHint',
      });
      // A read tool needs only the read scope and never changes anything.
      assert.equal(
        (await call('find_coding_problems', { limit: 0 }, 'study-log:read')).status,
        400,
      );

      // The algorithm problem memo (#556) is appended the same way and keeps its updated_at moving.
      await pool.query("UPDATE coding_problems SET updated_at = '2020-01-01' WHERE id = $1", [
        problemId,
      ]);
      const code = '```py\nprint(1)\n```';
      const added = await call('append_coding_problem_memo', { problemId, text: code });
      assert.equal(added.status, 200);
      assert.deepEqual(((await added.json()) as { result: unknown }).result, {
        problemId,
        addedCharacters: 18,
        memoLength: 31,
      });
      assert.deepEqual(await problemMemo(), {
        memo: `my approach\n\n${code}`,
        fresh: true,
      });
      for (const body of [{ problemId, text: ' ' }, { problemId: 0, text: 'x' }, { text: 'x' }]) {
        assert.equal((await call('append_coding_problem_memo', body)).status, 400);
      }
      assert.equal(
        (await call('append_coding_problem_memo', { problemId: 2147483000, text: 'x' })).status,
        404,
      );
      assert.equal(
        (await call('append_coding_problem_memo', { problemId, text: 'y'.repeat(49968) })).status,
        400,
      );
      assert.equal((await problemMemo())!.memo.length, 31);
      assert.equal(
        (await call('append_coding_problem_memo', { problemId, text: 'y'.repeat(49967) })).status,
        200,
      );
      assert.equal((await problemMemo())!.memo.length, 50000);
      assert.equal(
        (await call('append_coding_problem_memo', { problemId, text: 'x' }, 'study-log:read'))
          .status,
        403,
      );

      const rows = (
        await pool.query(
          "SELECT tool,action,result,entity,entity_id FROM audit_log WHERE actor_type='ai-tool' AND actor_id=$1 AND result='ok' ORDER BY id",
          [owner],
        )
      ).rows;
      assert.deepEqual(
        rows.map((r) => [r.tool, r.action, r.entity, String(r.entity_id)]),
        [
          ['append_study_log_memo', 'update', 'study_log', String(logId)],
          ['append_study_log_memo', 'update', 'study_log', String(logId)],
          ['append_study_log_memo', 'update', 'study_log', String(logId)],
          ['append_exercise_attempt_note', 'update', 'exercise_attempt', String(attemptId)],
          ['find_coding_problems', 'read', 'coding_problem', 'null'],
          ['find_coding_problems', 'read', 'coding_problem', 'null'],
          ['find_exercise_attempts', 'read', 'exercise_attempt', 'null'],
          ['append_coding_problem_memo', 'update', 'coding_problem', String(problemId)],
          ['append_coding_problem_memo', 'update', 'coding_problem', String(problemId)],
        ],
      );
      const audit = JSON.stringify(
        (await pool.query('SELECT after FROM audit_log WHERE actor_id=$1', [owner])).rows,
      );
      assert.ok(!audit.includes('First'), 'the audit row never holds the text');
    } finally {
      await pool.query('DELETE FROM study_logs WHERE id = $1', [logId]);
      await pool.query('DELETE FROM coding_problems WHERE id = $1', [problemId]);
      await pool.query('DELETE FROM textbooks WHERE id = $1', [book.rows[0]!.id]);
      server.close();
      await pool.end();
    }
  },
);
