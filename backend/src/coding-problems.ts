import { Router } from 'express';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod/v4';

import { auditChange } from './audit-log.js';
import { codingSummary } from './coding-summary.js';
import { codingTable, topicNotes } from './coding-table.js';
import { calendarDate } from './dates.js';
import { fingerprintOf, oncePerKey, requestKeyOf } from './request-keys.js';
import { firstRow } from './rows.js';
import { inTransaction, likePattern } from './sql.js';
import { parseId } from './standard/http.js';
import { missingOrInvalid } from './validation.js';

// The coding problem log (#368): problems with many attempts each.
export const codingSites = ['baekjoon', 'leetcode', 'other'] as const;
export type CodingSite = (typeof codingSites)[number];
export const codingResults = ['solved', 'partial', 'failed'] as const;

const day = calendarDate(
  z.string({ error: 'The date format is invalid' }),
  'The date must be in YYYY-MM-DD format',
);

// The link is shown on the screen, so only http and https pass: never a javascript: or data: URL.
const link = z
  .string({ error: 'The link format is invalid' })
  .trim()
  .refine((value) => value.length <= 500, 'The link must be at most 500 characters')
  .refine((value) => {
    try {
      const { protocol } = new URL(value);
      return (protocol === 'http:' || protocol === 'https:') && !/\s/.test(value);
    } catch {
      return false;
    }
  }, 'The link must start with http:// or https://');

const title = z
  .string(missingOrInvalid('Enter the problem title', 'The problem title format is invalid'))
  .trim()
  .refine((value) => value.length >= 1, 'Enter the problem title')
  .refine((value) => value.length <= 200, 'The problem title must be at most 200 characters')
  .regex(/^[^\r\n]*$/, 'The problem title must be on one line');

export const codeLimit = 20000;

// An attempt has no time (#554): minutes and the study log option are gone, and an old client's
// `minutes` or `studyLog` is ignored.
const attemptFields = {
  date: day.optional(),
  result: z.enum(codingResults, { error: 'The result must be solved, partial, or failed' }),
  language: z
    .string({ error: 'The language format is invalid' })
    .trim()
    .refine((value) => value.length <= 30, 'The language must be at most 30 characters')
    .regex(/^[^\r\n]*$/, 'The language must be on one line')
    .default('Python'),
  notes: z
    .string({ error: 'The notes format is invalid' })
    .refine((value) => value.length <= 5000, 'The notes must be at most 5000 characters')
    .default(''),
  // Kept exactly as sent (tabs, blank lines, trailing spaces). Left out on an edit keeps the stored code.
  code: z
    .string({ error: 'The code format is invalid' })
    .refine(
      (value) => value.length <= codeLimit,
      `The code must be at most ${codeLimit} characters`,
    )
    .optional(),
};
const asObject = { error: 'Send the attempt as a JSON object' };

export const attemptInput = z.object(attemptFields, asObject);

export const attemptUpdateInput = attemptInput;

// What identifies a problem on its site (dedupes the import in #369 and #370): the Baekjoon
// number, the LeetCode title slug in lower case, or short text for another site.
function keyIssue(site: CodingSite, key: string) {
  if (site === 'baekjoon' && !/^[1-9]\d{0,6}$/.test(key))
    return 'A Baekjoon problem number is digits only, like 1000';
  if (site === 'leetcode' && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(key))
    return 'A LeetCode problem is its title slug, like two-sum';
  if (site === 'other' && (key.length < 1 || key.length > 100 || /[\r\n]/.test(key)))
    return 'The problem ID must be 1 to 100 characters on one line';
  return undefined;
}

// The memo is kept exactly as sent: Markdown with its line breaks, indentation and code fences.
const memo = z
  .string({ error: 'The memo format is invalid' })
  .refine((value) => value.length <= 50000, 'The memo must be at most 50000 characters');

export const problemInput = z
  .object(
    {
      site: z.enum(codingSites, { error: 'The site must be baekjoon, leetcode, or other' }),
      problemKey: z
        .string(missingOrInvalid('Enter the problem ID', 'The problem ID format is invalid'))
        .trim()
        .refine((value) => value.length >= 1, 'Enter the problem ID'),
      title,
      url: link.optional(),
      // From solved.ac (#369): the tier and the tags.
      level: z
        .number({ error: 'The level format is invalid' })
        .int('The level format is invalid')
        .min(0, 'The level format is invalid')
        .max(40, 'The level format is invalid')
        .optional(),
      tags: z
        .array(z.string().regex(/^[a-z0-9_]{1,50}$/, 'A tag is lower-case letters, digits, or _'), {
          error: 'The tags format is invalid',
        })
        .max(30, 'There can be at most 30 tags')
        .default([]),
      memo: memo.default(''),
      // The first attempt, saved with the problem.
      attempt: attemptInput.optional(),
    },
    { error: 'Send the problem as a JSON object' },
  )
  .transform((input) => ({
    ...input,
    problemKey: input.site === 'leetcode' ? input.problemKey.toLowerCase() : input.problemKey,
  }))
  .superRefine((input, ctx) => {
    const issue = keyIssue(input.site, input.problemKey);
    if (issue) ctx.addIssue({ code: 'custom', message: issue, path: ['problemKey'] });
  });

export const problemMemoInput = z.object({ memo }, { error: 'Send the memo as a JSON object' });

export const problemUpdateInput = z.object(
  { title, url: link.nullable().default(null) },
  { error: 'Send the problem as a JSON object' },
);

export const problemListQuery = z
  .object({
    site: z
      .enum(codingSites, { error: 'The site must be baekjoon, leetcode, or other' })
      .optional(),
    result: z
      .enum(codingResults, { error: 'The result must be solved, partial, or failed' })
      .optional(),
    q: z
      .string({ error: 'The search term format is invalid' })
      .trim()
      .refine((value) => value.length <= 50, 'The search term must be at most 50 characters')
      .optional(),
    from: day.optional(),
    to: day.optional(),
    limit: z.coerce
      .number({ error: 'The limit is invalid' })
      .int('The limit is invalid')
      .min(1, 'The limit must be at least 1')
      .max(200, 'The limit must be at most 200')
      .default(50),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    error: 'The start date cannot be after the end date',
  });

export function defaultUrl(site: CodingSite, key: string) {
  if (site === 'baekjoon') return `https://www.acmicpc.net/problem/${key}`;
  if (site === 'leetcode') return `https://leetcode.com/problems/${key}/`;
  return null;
}

const problemColumns = `p.id, p.site, p.problem_key AS "problemKey", p.title, p.url, p.level, p.tags,
  p.difficulty, p.memo`;
const attemptColumns = `id, attempt_date AS date, result, language, notes, code`;

const problemNotFound = { error: 'Problem not found' };
const attemptNotFound = { error: 'Attempt not found' };
const duplicate = { error: 'This problem is already recorded. Add an attempt to it instead' };

const isDuplicate = (error: unknown) =>
  (error as { code?: string; constraint?: string }).code === '23505' &&
  (error as { constraint?: string }).constraint === 'coding_problems_site_key_key';

type Db = Pick<Pool | PoolClient, 'query'>;

async function loadAttempts(db: Db, problemId: number) {
  const { rows } = await db.query(
    `SELECT ${attemptColumns} FROM coding_attempts WHERE problem_id = $1
     ORDER BY attempt_date DESC, id DESC`,
    [problemId],
  );
  return rows;
}

type AttemptInput = z.output<typeof attemptInput>;
type Problem = { id: number; site: CodingSite; problemKey: string; title: string };

// Saves one attempt on `date`. Runs in the caller's transaction.
async function addAttempt(
  client: PoolClient,
  problem: Problem,
  input: AttemptInput,
  date: string,
  audit: (entity: string, id: number, summary: Record<string, unknown>) => Promise<void>,
) {
  const { rows } = await client.query(
    `INSERT INTO coding_attempts (problem_id, attempt_date, result, language, notes, code)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${attemptColumns}`,
    [problem.id, date, input.result, input.language, input.notes, input.code ?? ''],
  );
  await audit('coding_attempt', rows[0].id, {
    problemId: problem.id,
    date,
    result: input.result,
  });
  return rows[0];
}

// /api/coding (#368). The same rules as the other records: validated here, written in a
// transaction with its audit row.
export function codingRoutes(pool: Pool, today: () => string) {
  const router = Router();

  // The problems with how many attempts and the latest attempt. `result` and the
  // dates narrow by the latest attempt, so "solved" lists the problems whose last try solved them.
  router.get('/problems', async (req, res) => {
    const { site, result, q, from, to, limit } = problemListQuery.parse(req.query);
    const params: unknown[] = [];
    const where: string[] = [];
    if (site) where.push(`p.site = $${params.push(site)}`);
    if (result) where.push(`la.result = $${params.push(result)}`);
    if (from) where.push(`la.attempt_date >= $${params.push(from)}`);
    if (to) where.push(`la.attempt_date <= $${params.push(to)}`);
    if (q) {
      const pattern = `$${params.push(likePattern(q))}`;
      where.push(`(p.title ILIKE ${pattern} OR p.problem_key ILIKE ${pattern})`);
    }
    const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT ${problemColumns}, s.count::int AS "attemptCount",
         la.attempt_date AS "lastAttemptDate", la.result AS "lastResult"
       FROM coding_problems p
       LEFT JOIN LATERAL (
         SELECT count(*) AS count
         FROM coding_attempts WHERE problem_id = p.id) s ON true
       LEFT JOIN LATERAL (
         SELECT attempt_date, result FROM coding_attempts WHERE problem_id = p.id
         ORDER BY attempt_date DESC, id DESC LIMIT 1) la ON true
       ${filter}
       ORDER BY la.attempt_date DESC NULLS LAST, p.id DESC LIMIT $${params.push(limit)}`,
      params,
    );
    res.json({ problems: rows });
  });

  // The problem tables (#555): goal list items and recorded problems, once each.
  router.get('/table', async (_req, res) => {
    res.json({ problems: await codingTable(pool), notes: await topicNotes(pool) });
  });

  // Today's and this week's attempts, the streak and the language last used (#427).
  router.get('/summary', async (_req, res) => {
    res.json(await codingSummary(pool, today()));
  });

  router.get('/problems/:id', async (req, res) => {
    const id = parseId(req.params.id, 'problem');
    const { rows } = await pool.query(
      `SELECT ${problemColumns} FROM coding_problems p WHERE p.id = $1`,
      [id],
    );
    if (!rows[0]) return void res.status(404).json(problemNotFound);
    res.json({ problem: rows[0], attempts: await loadAttempts(pool, id) });
  });

  // Adds a problem, with its first attempt when one is sent.
  router.post('/problems', async (req, res) => {
    const input = problemInput.parse(req.body);
    const key = requestKeyOf(req);
    try {
      const created = await inTransaction(pool, (client) =>
        oncePerKey(client, key, fingerprintOf(req, input), async () => {
          const url = input.url ?? defaultUrl(input.site, input.problemKey);
          const { rows } = await client.query<Problem & { url: string | null }>(
            `INSERT INTO coding_problems (site, problem_key, title, url, level, tags, memo)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id, site, problem_key AS "problemKey", title, url, level, tags, memo`,
            [
              input.site,
              input.problemKey,
              input.title,
              url,
              input.level ?? null,
              input.tags,
              input.memo,
            ],
          );
          const problem = firstRow(rows);
          await auditChange(req, res, client, 'create', 'coding_problem', problem.id, {
            site: problem.site,
            problemKey: problem.problemKey,
            title: problem.title,
          });
          const attempts = input.attempt
            ? [
                await addAttempt(
                  client,
                  problem,
                  input.attempt,
                  input.attempt.date ?? today(),
                  (entity, id, summary) =>
                    auditChange(req, res, client, 'create', entity, id, summary),
                ),
              ]
            : [];
          return { problem, attempts };
        }),
      );
      res.status(201).json(created);
    } catch (error) {
      if (!isDuplicate(error)) throw error;
      res.status(409).json(duplicate);
    }
  });

  // The memo of a problem (#556), replaced as a whole.
  router.put('/problems/:id/memo', async (req, res) => {
    const id = parseId(req.params.id, 'problem');
    const input = problemMemoInput.parse(req.body);
    const found = await inTransaction(pool, async (client) => {
      const { rows } = await client.query(
        `UPDATE coding_problems p SET memo = $2, updated_at = now() WHERE p.id = $1
         RETURNING ${problemColumns}`,
        [id, input.memo],
      );
      if (!rows[0]) return undefined;
      await auditChange(req, res, client, 'update', 'coding_problem', id, {
        memoLength: input.memo.length,
      });
      return rows[0];
    });
    if (!found) return void res.status(404).json(problemNotFound);
    res.json({ problem: found });
  });

  // The title and the link; the site and the ID name the problem and stay.
  router.put('/problems/:id', async (req, res) => {
    const id = parseId(req.params.id, 'problem');
    const input = problemUpdateInput.parse(req.body);
    const found = await inTransaction(pool, async (client) => {
      // A removed link falls back to the site's own address.
      const { rows } = await client.query<{ id: number; site: CodingSite; problemKey: string }>(
        'SELECT id, site, problem_key AS "problemKey" FROM coding_problems WHERE id = $1 FOR UPDATE',
        [id],
      );
      if (!rows[0]) return undefined;
      const url = input.url ?? defaultUrl(rows[0].site, rows[0].problemKey);
      const { rows: saved } = await client.query(
        `UPDATE coding_problems p SET title = $2, url = $3, updated_at = now() WHERE p.id = $1
         RETURNING ${problemColumns}`,
        [id, input.title, url],
      );
      await auditChange(req, res, client, 'update', 'coding_problem', id, { title: input.title });
      return saved[0];
    });
    if (!found) return void res.status(404).json(problemNotFound);
    res.json({ problem: found });
  });

  // Its attempts go with it; study logs made from them stay.
  router.delete('/problems/:id', async (req, res) => {
    const id = parseId(req.params.id, 'problem');
    const deleted = await inTransaction(pool, async (client) => {
      const removed = await client.query(
        'DELETE FROM coding_problems WHERE id = $1 RETURNING site, problem_key AS "problemKey", title',
        [id],
      );
      if (removed.rows[0])
        await auditChange(req, res, client, 'delete', 'coding_problem', id, removed.rows[0]);
      return removed.rowCount;
    });
    if (!deleted) return void res.status(404).json(problemNotFound);
    res.status(204).end();
  });

  router.post('/problems/:id/attempts', async (req, res) => {
    const id = parseId(req.params.id, 'problem');
    const input = attemptInput.parse(req.body);
    const attempt = await inTransaction(pool, async (client) => {
      // The problem stays while its attempt is added.
      const { rows } = await client.query<Problem>(
        `SELECT id, site, problem_key AS "problemKey", title FROM coding_problems
         WHERE id = $1 FOR SHARE`,
        [id],
      );
      if (!rows[0]) return undefined;
      return addAttempt(
        client,
        rows[0],
        input,
        input.date ?? today(),
        (entity, entityId, summary) =>
          auditChange(req, res, client, 'create', entity, entityId, summary),
      );
    });
    if (!attempt) return void res.status(404).json(problemNotFound);
    res.status(201).json({ attempt });
  });

  // A left-out date keeps the stored one.
  router.put('/attempts/:id', async (req, res) => {
    const id = parseId(req.params.id, 'attempt');
    const input = attemptUpdateInput.parse(req.body);
    const attempt = await inTransaction(pool, async (client) => {
      const { rows } = await client.query(
        `UPDATE coding_attempts SET attempt_date = COALESCE($2::date, attempt_date), result = $3,
           language = $4, notes = $5, code = COALESCE($6, code), updated_at = now()
         WHERE id = $1 RETURNING ${attemptColumns}, problem_id AS "problemId"`,
        [id, input.date ?? null, input.result, input.language, input.notes, input.code ?? null],
      );
      if (!rows[0]) return undefined;
      await auditChange(req, res, client, 'update', 'coding_attempt', id, {
        problemId: rows[0].problemId,
        date: rows[0].date,
        result: input.result,
      });
      return rows[0];
    });
    if (!attempt) return void res.status(404).json(attemptNotFound);
    const { problemId: _problemId, ...shown } = attempt;
    res.json({ attempt: shown });
  });

  router.delete('/attempts/:id', async (req, res) => {
    const id = parseId(req.params.id, 'attempt');
    const deleted = await inTransaction(pool, async (client) => {
      const removed = await client.query(
        'DELETE FROM coding_attempts WHERE id = $1 RETURNING problem_id AS "problemId", result',
        [id],
      );
      if (removed.rows[0])
        await auditChange(req, res, client, 'delete', 'coding_attempt', id, removed.rows[0]);
      return removed.rowCount;
    });
    if (!deleted) return void res.status(404).json(attemptNotFound);
    res.status(204).end();
  });

  return router;
}
