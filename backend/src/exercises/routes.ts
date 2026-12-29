import { Router } from 'express';
import type { Pool } from 'pg';

import { auditChange } from '../audit-log.js';
import { claudeSlots } from '../claude-call.js';
import { detectFormat, receive } from '../exercise-files.js';
import { ExtractionError, type Extractor } from '../extraction.js';
import { countPdfPages } from '../pdf-pages.js';
import { fingerprintOf, oncePerKey, requestKeyOf } from '../request-keys.js';
import { inTransaction } from '../sql.js';
import { HttpError, parseId, requestIdOf } from '../standard/http.js';
import {
  chapterExists,
  insertExercise,
  listChapterExercises,
  listTextbookExercises,
  textbookAndChapterExist,
} from './queries.js';
import { busy, isMissingReference, maxExtractionPages } from './responses.js';
import {
  answersInput,
  exerciseBulkInput,
  exerciseInput,
  extractionKind,
  textbookListQuery,
} from './schemas.js';
import { contentNotFound, type Reply, saveAnswers, saveBulk } from './service.js';

// Listing and adding the exercises of one chapter: /api/textbooks/:textbookId/contents/:contentId/exercises
// Also reading problems or answers out of a file and saving them at once (#30).
export function contentExerciseRoutes(pool: Pool, extractor: Extractor) {
  const router = Router({ mergeParams: true });
  // Chapters being read right now: a second request for one is answered 409 instead of paying
  // twice.
  const extracting = new Set<number>();
  const target = (params: Record<string, string>) => ({
    textbookId: parseId(params['textbookId'], 'textbook'),
    contentId: parseId(params['contentId'], 'contents entry'),
  });

  router.get('/', async (req, res) => {
    const { textbookId, contentId } = target(req.params);
    if (!(await chapterExists(pool, textbookId, contentId)))
      return void res.status(404).json(contentNotFound);
    res.json({ exercises: await listChapterExercises(pool, textbookId, contentId) });
  });

  router.post('/', async (req, res) => {
    const { textbookId, contentId } = target(req.params);
    const exercise = exerciseInput.parse(req.body);
    const key = requestKeyOf(req);
    try {
      // A retry with the same Idempotency-Key gets the first answer and adds nothing (#582).
      const added = await inTransaction(pool, (client) =>
        oncePerKey(
          client,
          key,
          fingerprintOf(req, { textbookId, contentId, exercise }),
          async () => {
            if (!(await chapterExists(client, textbookId, contentId, 'share')))
              throw new HttpError(404, contentNotFound.error);
            const saved = await insertExercise(client, textbookId, contentId, exercise);
            await auditChange(req, res, client, 'create', 'exercise', saved.id, {
              textbookId,
              contentId,
              number: exercise.number,
            });
            return saved;
          },
        ),
      );
      res.status(201).json({ exercise: added });
    } catch (error) {
      // A chapter that does not exist, or belongs to another textbook, fails the foreign key.
      if (!isMissingReference(error)) throw error;
      res.status(404).json(contentNotFound);
    }
  });

  // Reads the problems, or the answers, in one PDF or photo with Claude (#30) and returns them for
  // review. Nothing is saved, and the file is not kept.
  router.post('/extract', async (req, res) => {
    // As for uploads (#28): another site's form cannot add this header, and reading costs money.
    if (req.get('x-requested-with') !== 'study-log')
      return void res.status(403).json({ error: 'Read files from the study log app' });
    if (!req.is('multipart/form-data'))
      return void res.status(415).json({ error: 'Send the file as multipart/form-data' });
    const { textbookId, contentId } = target(req.params);
    // Before reading the body, as for uploads.
    if (!(await chapterExists(pool, textbookId, contentId)))
      return void res.status(404).json(contentNotFound);
    if (extracting.has(contentId))
      return void res.status(409).json({ error: 'A file is already being read for this section' });
    // At most a few paid calls at once, counted before the body is read (#267).
    if (!claudeSlots.enter()) return void busy(res);
    extracting.add(contentId);
    try {
      if (!(await receive(req, res))) return;
      const kind = extractionKind.parse(
        (req.body as Record<string, unknown> | undefined)?.['kind'],
      );
      const file = req.file;
      if (!file || file.size === 0) return void res.status(400).json({ error: 'Choose a file' });
      const format = detectFormat(file.buffer);
      if (!format)
        return void res.status(415).json({ error: 'Only PDF, JPEG and PNG files can be read' });
      // Too many pages would be paid for and then refused as too much to read (#267).
      const pages = format.type === 'application/pdf' ? countPdfPages(file.buffer) : undefined;
      if (pages !== undefined && pages > maxExtractionPages)
        return void res.status(400).json({
          error: `The PDF has ${pages} pages. Read at most ${maxExtractionPages} pages at once`,
        });
      // A request the person gave up on (tab closed) stops the paid call too.
      const stop = new AbortController();
      res.on('close', () => {
        if (!res.writableFinished) stop.abort();
      });
      try {
        res.json(
          await extractor({
            bytes: file.buffer,
            type: format.type,
            kind,
            signal: stop.signal,
            requestId: requestIdOf(res),
          }),
        );
      } catch (error) {
        if (!(error instanceof ExtractionError)) throw error;
        res.status(error.status).json({ error: error.message });
      }
    } finally {
      claudeSlots.leave();
      extracting.delete(contentId);
    }
  });

  // All or nothing: the transaction commits only when the service answered below 400.
  const saveAll = (
    run: (client: Parameters<typeof saveBulk>[0]) => Promise<Reply>,
    audit: (client: Parameters<typeof saveBulk>[0]) => Promise<unknown>,
  ) =>
    inTransaction<Reply>(
      pool,
      async (client) => {
        const reply = await run(client);
        if (reply.status < 400) await audit(client);
        return reply;
      },
      (reply) => reply.status < 400,
    );

  // Saves reviewed problems into the chapter, with their answers, all or nothing (#30).
  router.post('/bulk', async (req, res) => {
    const { textbookId, contentId } = target(req.params);
    const { exercises } = exerciseBulkInput.parse(req.body);
    const key = requestKeyOf(req);
    // A retry with the same Idempotency-Key gets the first answer and adds nothing (#770). A refusal rolls back, so it
    // is not kept as the answer.
    const reply = await inTransaction<Reply>(
      pool,
      (client) =>
        oncePerKey(
          client,
          key,
          fingerprintOf(req, { textbookId, contentId, exercises }),
          async () => {
            const saved = await saveBulk(client, textbookId, contentId, exercises);
            if (saved.status < 400)
              await auditChange(req, res, client, 'create', 'exercise', null, {
                textbookId,
                contentId,
                saved: exercises.length,
              });
            return saved;
          },
        ),
      (saved) => saved.status < 400,
    );
    res.status(reply.status).json(reply.body);
  });

  // Saves answers read from an answers-only file into the chapter's exercises they were matched
  // to, replacing answers already there, all or nothing (#30).
  router.put('/answers', async (req, res) => {
    const { textbookId, contentId } = target(req.params);
    const { answers } = answersInput.parse(req.body);
    const reply = await saveAll(
      (client) => saveAnswers(client, textbookId, contentId, answers),
      (client) =>
        auditChange(req, res, client, 'update', 'exercise_answer', null, {
          textbookId,
          contentId,
          exerciseIds: answers.map((answer) => answer.exerciseId),
        }),
    );
    res.status(reply.status).json(reply.body);
  });

  return router;
}

// Exercises across a textbook (#27): /api/textbooks/:textbookId/exercises?contentId=&important=
// Ordered as the contents are (chapter, then its sections), then in the order they were added.
export function textbookExerciseRoutes(pool: Pool) {
  const router = Router({ mergeParams: true });

  router.get('/', async (req, res) => {
    const textbookId = parseId((req.params as Record<string, string>)['textbookId'], 'textbook');
    const { contentId, important } = textbookListQuery.parse(req.query);
    const { textbook, content } = await textbookAndChapterExist(pool, textbookId, contentId);
    if (!textbook) return void res.status(404).json({ error: 'Textbook not found' });
    if (contentId !== undefined && !content) return void res.status(404).json(contentNotFound);
    res.json({ exercises: await listTextbookExercises(pool, textbookId, contentId, important) });
  });

  return router;
}
