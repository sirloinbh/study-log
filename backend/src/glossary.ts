import { type Request, type Response, Router } from 'express';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod/v4';

import { auditChange } from './audit-log.js';
import { calendarDate } from './dates.js';
import { inTransaction, likePattern } from './sql.js';
import { parseId } from './standard/http.js';
import { missingOrInvalid } from './validation.js';

// Glossary (#722, epic #721): terms and textbook notes with a Markdown description and related entries.
export const glossaryKinds = ['term', 'textbook'] as const;
export const glossarySorts = ['newest', 'oldest', 'title', 'updated'] as const;

export const glossaryLimits = {
  title: 200,
  description: 50000,
  location: 200,
  related: 50,
  search: 100,
} as const;

const kind = z.enum(glossaryKinds, { error: 'The kind must be term or textbook' });

const day = (label: string) =>
  calendarDate(
    z.string({ error: `The ${label} format is invalid` }),
    `The ${label} must be in YYYY-MM-DD format`,
  );

const positiveId = (label: string) =>
  z
    .number({ error: `The ${label} is invalid` })
    .int(`The ${label} is invalid`)
    .min(1, `The ${label} is invalid`)
    .max(Number.MAX_SAFE_INTEGER, `The ${label} is invalid`);

const limited = (label: string, max: number) =>
  z
    .string({ error: `The ${label} format is invalid` })
    .refine((value) => value.length <= max, `The ${label} must be at most ${max} characters`);

export const glossaryInput = z
  .object(
    {
      kind,
      title: z
        .string(missingOrInvalid('Enter the title', 'The title format is invalid'))
        .trim()
        .refine((value) => value.length >= 1, 'Enter the title')
        .refine(
          (value) => value.length <= glossaryLimits.title,
          `The title must be at most ${glossaryLimits.title} characters`,
        ),
      description: limited('description', glossaryLimits.description).default(''),
      date: day('date').optional().describe('YYYY-MM-DD; today when left out'),
      textbookId: positiveId('textbook ID').nullable().default(null),
      location: limited('location', glossaryLimits.location)
        .transform((value) => value.trim())
        .default(''),
      relatedIds: z
        .array(positiveId('related entry ID'), { error: 'The related entries must be a list' })
        .max(
          glossaryLimits.related,
          `An entry can have at most ${glossaryLimits.related} related entries`,
        )
        .default([])
        .transform((ids) => [...new Set(ids)]),
    },
    { error: 'Send the glossary entry as a JSON object' },
  )
  .superRefine((entry, ctx) => {
    if (entry.kind !== 'term') return;
    if (entry.textbookId !== null)
      ctx.addIssue({
        code: 'custom',
        path: ['textbookId'],
        message: 'A term cannot have a textbook; save it as a textbook note',
      });
    if (entry.location !== '')
      ctx.addIssue({
        code: 'custom',
        path: ['location'],
        message: 'A term cannot have a location; save it as a textbook note',
      });
  });
export type GlossaryInput = z.infer<typeof glossaryInput>;

const queryId = z.coerce
  .number({ error: 'The textbook ID is invalid' })
  .int('The textbook ID is invalid')
  .min(1, 'The textbook ID is invalid')
  .max(Number.MAX_SAFE_INTEGER, 'The textbook ID is invalid');

export const glossaryListQuery = z
  .object({
    q: z
      .string({ error: 'The search text is invalid' })
      .trim()
      .refine(
        (value) => value.length <= glossaryLimits.search,
        `The search text must be at most ${glossaryLimits.search} characters`,
      )
      .optional(),
    kind: kind.optional(),
    textbookId: queryId.optional(),
    from: day('start date').optional(),
    to: day('end date').optional(),
    sort: z
      .enum(glossarySorts, { error: 'The sort must be newest, oldest, title or updated' })
      .default('newest'),
    limit: z.coerce
      .number({ error: 'The limit is invalid' })
      .int('The limit is invalid')
      .min(1, 'The limit must be at least 1')
      .max(500, 'The limit must be at most 500')
      .default(50),
    offset: z.coerce
      .number({ error: 'The offset is invalid' })
      .int('The offset is invalid')
      .min(0, 'The offset must be 0 or more')
      .max(1_000_000, 'The offset must be at most 1000000')
      .default(0)
      .describe('How many matches to skip, for the next page'),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    path: ['to'],
    message: 'The end date must be on or after the start date',
  });

const timestamp = (column: string) =>
  `to_char(${column} AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD HH24:MI')`;

// The related entries of `e`, by title. A link is stored once per pair, so both sides are read.
const relatedColumn = `COALESCE((
    SELECT json_agg(json_build_object('id', r.id, 'title', r.title, 'kind', r.kind) ORDER BY lower(r.title), r.id)
    FROM glossary_links l
    JOIN glossary_entries r ON r.id = CASE WHEN l.entry_a = e.id THEN l.entry_b ELSE l.entry_a END
    WHERE l.entry_a = e.id OR l.entry_b = e.id
  ), '[]'::json) AS related`;

const columns = `e.id, e.kind, e.title, e.description, to_char(e.entry_date, 'YYYY-MM-DD') AS date,
  e.textbook_id AS "textbookId", t.title AS "textbookTitle", e.location,
  ${relatedColumn},
  ${timestamp('e.created_at')} AS "createdAt", ${timestamp('e.updated_at')} AS "updatedAt"`;

const from = 'glossary_entries e LEFT JOIN textbooks t ON t.id = e.textbook_id';

const orderBy: Record<(typeof glossarySorts)[number], string> = {
  newest: 'e.entry_date DESC, e.id DESC',
  oldest: 'e.entry_date, e.id',
  title: 'lower(e.title), e.id',
  updated: 'e.updated_at DESC, e.id DESC',
};

const notFound = { error: 'Glossary entry not found' };

class InputProblem extends Error {}

type Db = Pick<PoolClient, 'query'>;

const readEntry = async (db: Db, id: number) =>
  (await db.query(`SELECT ${columns} FROM ${from} WHERE e.id = $1`, [id])).rows[0] as
    Record<string, unknown> | undefined;

// The textbook and the related entries must be the user's own (row-level security hides the others, but a foreign
// key does not), and they are locked so they cannot be deleted before the save commits.
async function checkReferences(db: Db, entry: GlossaryInput, self?: number) {
  if (entry.textbookId !== null) {
    const book = await db.query('SELECT 1 FROM textbooks WHERE id = $1 FOR SHARE', [
      entry.textbookId,
    ]);
    if (!book.rowCount) throw new InputProblem('The textbook was not found');
  }
  if (self !== undefined && entry.relatedIds.includes(self))
    throw new InputProblem('An entry cannot be related to itself');
  if (entry.relatedIds.length === 0) return;
  const found = await db.query('SELECT id FROM glossary_entries WHERE id = ANY($1) FOR SHARE', [
    entry.relatedIds,
  ]);
  if (found.rowCount !== entry.relatedIds.length)
    throw new InputProblem('A related entry was not found');
}

async function writeLinks(db: Db, id: number, relatedIds: number[]) {
  await db.query('DELETE FROM glossary_links WHERE entry_a = $1 OR entry_b = $1', [id]);
  if (relatedIds.length === 0) return;
  await db.query(
    `INSERT INTO glossary_links (entry_a, entry_b)
     SELECT least($1::bigint, other), greatest($1::bigint, other) FROM unnest($2::bigint[]) AS other
     ON CONFLICT DO NOTHING`,
    [id, relatedIds],
  );
}

// Glossary entries: /api/glossary
export function glossaryRoutes(pool: Pool, today: () => string) {
  const router = Router();

  // Every entry with every word of q in its title, description or location (ignoring case), filtered and sorted.
  router.get('/', async (req, res) => {
    const query = glossaryListQuery.parse(req.query);
    const values: unknown[] = [];
    const ph = (value: unknown) => {
      values.push(value);
      return `$${values.length}`;
    };
    const where: string[] = [];
    for (const word of (query.q ?? '').split(/\s+/).filter(Boolean)) {
      const pattern = ph(likePattern(word));
      where.push(
        `(e.title ILIKE ${pattern} OR e.description ILIKE ${pattern} OR e.location ILIKE ${pattern})`,
      );
    }
    if (query.kind) where.push(`e.kind = ${ph(query.kind)}`);
    if (query.textbookId) where.push(`e.textbook_id = ${ph(query.textbookId)}`);
    if (query.from) where.push(`e.entry_date >= ${ph(query.from)}`);
    if (query.to) where.push(`e.entry_date <= ${ph(query.to)}`);
    const condition = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const filterValues = [...values];
    const { rows } = await pool.query(
      `SELECT ${columns}, count(*) OVER ()::int AS total FROM ${from} ${condition}
       ORDER BY ${orderBy[query.sort]} LIMIT ${ph(query.limit)} OFFSET ${ph(query.offset)}`,
      values,
    );
    let total = (rows[0] as { total?: number } | undefined)?.total ?? 0;
    // A page past the end has no row to carry the count.
    if (rows.length === 0 && query.offset > 0) {
      const counted = await pool.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM ${from} ${condition}`,
        filterValues,
      );
      total = counted.rows[0]?.total ?? 0;
    }
    res.json({ entries: rows.map(({ total: _total, ...entry }) => entry), total });
  });

  // Every entry's id, kind and title, for picking related entries.
  router.get('/options', async (_req, res) => {
    const { rows } = await pool.query(
      'SELECT id, kind, title FROM glossary_entries ORDER BY lower(title), id',
    );
    res.json({ options: rows });
  });

  router.get('/:id', async (req, res) => {
    const id = parseId(req.params.id, 'glossary entry');
    const entry = await readEntry(pool, id);
    if (!entry) return void res.status(404).json(notFound);
    res.json({ entry });
  });

  // Writes an entry (a new one without id) and its links in one transaction. Answers the saved entry, undefined when
  // id is not found, or null when it already sent a 400.
  const save = async (req: Request, res: Response, id?: number) => {
    const entry = glossaryInput.parse(req.body);
    const date = entry.date ?? today();
    try {
      return await inTransaction(pool, async (client) => {
        await checkReferences(client, entry, id);
        const values = [
          entry.kind,
          entry.title,
          entry.description,
          date,
          entry.textbookId,
          entry.location,
        ];
        const written =
          id === undefined
            ? await client.query<{ id: number }>(
                `INSERT INTO glossary_entries (kind, title, description, entry_date, textbook_id, location)
                 VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
                values,
              )
            : await client.query<{ id: number }>(
                `UPDATE glossary_entries SET kind = $1, title = $2, description = $3, entry_date = $4,
                   textbook_id = $5, location = $6, updated_at = now()
                 WHERE id = $7 RETURNING id`,
                [...values, id],
              );
        const saved = written.rows[0];
        if (!saved) return undefined;
        await writeLinks(client, saved.id, entry.relatedIds);
        await auditChange(
          req,
          res,
          client,
          id === undefined ? 'create' : 'update',
          'glossary_entry',
          saved.id,
          { kind: entry.kind, title: entry.title },
        );
        return readEntry(client, saved.id);
      });
    } catch (error) {
      if (error instanceof InputProblem) {
        res.status(400).json({ error: error.message });
        return null;
      }
      throw error;
    }
  };

  router.post('/', async (req, res) => {
    const entry = await save(req, res);
    if (entry === null) return;
    res.status(201).json({ entry });
  });

  router.put('/:id', async (req, res) => {
    const id = parseId(req.params.id, 'glossary entry');
    const entry = await save(req, res, id);
    if (entry === null) return;
    if (!entry) return void res.status(404).json(notFound);
    res.json({ entry });
  });

  // Its links go with it (ON DELETE CASCADE); the related entries stay.
  router.delete('/:id', async (req, res) => {
    const id = parseId(req.params.id, 'glossary entry');
    const deleted = await inTransaction(pool, async (client) => {
      const removed = await client.query<{ title: string; kind: string }>(
        'DELETE FROM glossary_entries WHERE id = $1 RETURNING title, kind',
        [id],
      );
      const row = removed.rows[0];
      if (row)
        await auditChange(req, res, client, 'delete', 'glossary_entry', id, {
          kind: row.kind,
          title: row.title,
        });
      return removed.rowCount;
    });
    if (!deleted) return void res.status(404).json(notFound);
    res.status(204).end();
  });

  return router;
}
