import { Router } from 'express';
import type { Pool } from 'pg';

import { auditChange } from '../audit-log.js';
import { removeStoredFiles, storedKeys } from '../exercise-files.js';
import type { FileStorage } from '../file-storage.js';
import { inTransaction } from '../sql.js';
import { HttpError, parseId } from '../standard/http.js';
import type { Translator } from '../translation.js';
import {
  deleteAnswer,
  deleteExercise,
  exerciseExists,
  getAnswerBody,
  getExercise,
  holdExercise,
  setImportant,
  updateExercise,
  upsertAnswer,
} from './queries.js';
import { answerNotFound, isMissingReference, notFound } from './responses.js';
import { answerInput, exerciseInput, importantInput } from './schemas.js';
import { addTranslationRoutes } from './translation-routes.js';

// Reading, editing and deleting one exercise, its answer and its translation:
// /api/exercises/:id(/answer|/translation)
export function exerciseRoutes(pool: Pool, translator: Translator, storage: FileStorage) {
  const router = Router();

  router.get('/:id', async (req, res) => {
    const exercise = await getExercise(pool, parseId(req.params.id, 'exercise'));
    if (!exercise) return void res.status(404).json(notFound);
    res.json({ exercise });
  });

  // Replaces number, body and the important mark; the chapter stays as it is.
  router.put('/:id', async (req, res) => {
    const id = parseId(req.params.id, 'exercise');
    const input = exerciseInput.parse(req.body);
    const exercise = await inTransaction(pool, async (client) => {
      const changed = await updateExercise(client, id, input);
      if (changed)
        await auditChange(req, res, client, 'update', 'exercise', id, { number: input.number });
      return changed;
    });
    if (!exercise) return void res.status(404).json(notFound);
    res.json({ exercise });
  });

  // Marks or unmarks the exercise as important (#27), leaving the rest as it is.
  router.patch('/:id/important', async (req, res) => {
    const id = parseId(req.params.id, 'exercise');
    const { important } = importantInput.parse(req.body);
    const exercise = await inTransaction(pool, async (client) => {
      const changed = await setImportant(client, id, important);
      if (changed) await auditChange(req, res, client, 'update', 'exercise', id, { important });
      return changed;
    });
    if (!exercise) return void res.status(404).json(notFound);
    res.json({ exercise });
  });

  // Its stored files go too (#209), after the row is deleted and committed (#265); a file S3 will
  // not remove is logged for a sweep and never blocks or undoes the delete.
  router.delete('/:id', async (req, res) => {
    const id = parseId(req.params.id, 'exercise');
    let keys: string[] = [];
    const reply = await inTransaction<{ status: number; body?: unknown }>(
      pool,
      async (client) => {
        const stored = await storedKeys(client, { exerciseId: id });
        if (!(await deleteExercise(client, id))) return { status: 404, body: notFound };
        await auditChange(req, res, client, 'delete', 'exercise', id, {});
        keys = stored;
        return { status: 204 };
      },
      (reply) => reply.status < 400,
    );
    if (reply.status === 204) await removeStoredFiles(storage, keys);
    if (reply.body === undefined) return void res.status(reply.status).end();
    res.status(reply.status).json(reply.body);
  });

  // The answer of one exercise (#26): `{ answer: null }` until one is saved.
  router.get('/:id/answer', async (req, res) => {
    const id = parseId(req.params.id, 'exercise');
    const body = await getAnswerBody(pool, id);
    if (body === undefined) return void res.status(404).json(notFound);
    res.json({ answer: body === null ? null : { exerciseId: id, body } });
  });

  // Saves the answer, replacing the one already there.
  router.put('/:id/answer', async (req, res) => {
    const id = parseId(req.params.id, 'exercise');
    const { body } = answerInput.parse(req.body);
    try {
      const answer = await inTransaction(pool, async (client) => {
        if (!(await holdExercise(client, id))) throw new HttpError(404, notFound.error);
        const saved = await upsertAnswer(client, id, body);
        await auditChange(req, res, client, 'update', 'exercise_answer', id, { exerciseId: id });
        return saved;
      });
      res.json({ answer });
    } catch (error) {
      // The exercise does not exist (or was just deleted): its foreign key fails.
      if (!isMissingReference(error)) throw error;
      res.status(404).json(notFound);
    }
  });

  addTranslationRoutes(router, pool, translator);

  router.delete('/:id/answer', async (req, res) => {
    const id = parseId(req.params.id, 'exercise');
    const removed = await inTransaction(pool, async (client) => {
      const done = await deleteAnswer(client, id);
      if (done)
        await auditChange(req, res, client, 'delete', 'exercise_answer', id, { exerciseId: id });
      return done;
    });
    if (removed) return void res.status(204).end();
    // Nothing deleted: say whether the exercise or only its answer is missing.
    res.status(404).json((await exerciseExists(pool, id)) ? answerNotFound : notFound);
  });

  return router;
}
