// Who is asking (#577, epic sirloinbh/project-standards#1321). The sign-in sets `req.user`; `userScope` keeps that
// user for the rest of the request, and `scopedPool` tells Postgres who it is on every connection the request
// uses (`app.user_id`, the setting the row-level security policies read). Code that has no request (jobs,
// migrations) uses the plain pool and sets nothing.
import { AsyncLocalStorage } from 'node:async_hooks';

import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Pool, PoolClient } from 'pg';

import { HttpError } from './standard/http.js';

/** The setting the row-level security policies read. */
const USER_SETTING = 'app.user_id';

const current = new AsyncLocalStorage<{ userId: string; owner: boolean }>();

/**
 * Who may use the API (#577). `ownerUserId` is the shared-auth id of the one user who has data today (OWNER_USER_ID).
 * `isolated` is true when the database role cannot skip row-level security (`dbIsolated`); until it is, the rows of
 * different users are not kept apart by the database, so only the owner is let in.
 */
export type Access = { ownerUserId: string | undefined; isolated: boolean };

// Paths that still hold single-owner data (no user_id yet): the Level module (a central module with its own tables).
const ownerOnlyPaths = ['/level'];
// Express matches routes without regard to letter case, so the comparison does too.
const isOwnerOnlyPath = (requestPath: string) => {
  const path = requestPath.toLowerCase();
  return ownerOnlyPaths.some((prefix) => path.startsWith(prefix));
};

/** True when the running request is the owner's (or when no access rule is set, as in tests and local runs). */
export function currentIsOwner(): boolean {
  return current.getStore()?.owner ?? true;
}

/** Whether the connection's role is subject to row-level security: not a superuser and without BYPASSRLS. */
export async function dbIsolated(pool: Pick<Pool, 'query'>): Promise<boolean> {
  const { rows } = await pool.query<{ isolated: boolean }>(
    'SELECT NOT (rolsuper OR rolbypassrls) AS isolated FROM pg_roles WHERE rolname = current_user',
  );
  return rows[0]?.isolated === true;
}

/** Reads the access rule at startup. Refuses to start when nothing keeps users apart and the owner is unknown. */
export async function accessFromEnv(
  pool: Pick<Pool, 'query'>,
  env: Record<string, string | undefined> = process.env,
): Promise<Access> {
  const isolated = await dbIsolated(pool);
  const ownerUserId = env['OWNER_USER_ID'] || undefined;
  if (!isolated && !ownerUserId) {
    throw new Error(
      'OWNER_USER_ID is required: the database role skips row-level security, so only the owner may use the API',
    );
  }
  return { ownerUserId, isolated };
}

/** The signed-in user of the running request, or undefined outside a request. */
export function currentUserId(): string | undefined {
  return current.getStore()?.userId;
}

/** The id of the signed-in user (`req.user.id`), or undefined when there is no sign-in or the id is empty. */
function userIdOf(req: Request): string | undefined {
  const user: unknown = (req as { user?: unknown }).user;
  if (
    typeof user === 'object' &&
    user !== null &&
    'id' in user &&
    typeof user.id === 'string' &&
    user.id !== ''
  ) {
    return user.id;
  }
  return undefined;
}

/**
 * Keeps the user for the rest of the request. A request with no user is refused (the sign-in middleware already did
 * that; this is the second guard). Register it only when the sign-in is on, right after it.
 */
export function userScope(access?: Access): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const userId = userIdOf(req);
    // The one route the sign-in lets through with no session (the health check): it touches no user data.
    if (userId === undefined && req.path === '/health') {
      next();
      return;
    }
    if (userId === undefined) {
      res.status(401).json({ error: 'Sign in required' });
      return;
    }
    const owner = access === undefined || userId === access.ownerUserId;
    if (access && !owner && (!access.isolated || isOwnerOnlyPath(req.path))) {
      res.status(403).json({ error: 'This account has no access to this yet' });
      return;
    }
    current.run({ userId, owner }, next);
  };
}

async function scopedClient(pool: Pool, userId: string): Promise<PoolClient> {
  const client = await pool.connect();
  try {
    await client.query('SELECT set_config($1, $2, false)', [USER_SETTING, userId]);
  } catch (error) {
    client.release(true);
    throw error;
  }
  const release = client.release.bind(client);
  // The user must never reach the next request on a pooled connection: reset it, or destroy the connection.
  client.release = (destroy?: boolean | Error) => {
    if (destroy) return release(destroy);
    client.query('RESET ' + USER_SETTING).then(
      () => release(),
      () => release(true),
    );
  };
  return client;
}

/**
 * The pool a request uses. Inside a request (`userScope` ran) every `connect()` and `query()` runs on a connection
 * whose `app.user_id` is the signed-in user; outside a request it is the plain pool. `resolve` says who the user is
 * (default: the request's user); `userPool` fixes it.
 */
export function scopedPool(pool: Pool, resolve: () => string | undefined = currentUserId): Pool {
  return new Proxy(pool, {
    get(target, property, receiver) {
      if (property === 'connect') {
        return (...args: unknown[]) => {
          const userId = resolve();
          if (userId === undefined || args.length > 0)
            return (target.connect as (...a: unknown[]) => unknown)(...args);
          return scopedClient(target, userId);
        };
      }
      if (property === 'query') {
        return async (...args: unknown[]) => {
          const userId = resolve();
          if (userId === undefined) return (target.query as (...a: unknown[]) => unknown)(...args);
          const client = await scopedClient(target, userId);
          try {
            return await (client.query as (...a: unknown[]) => unknown)(...args);
          } finally {
            client.release();
          }
        };
      }
      const value: unknown = Reflect.get(target, property, receiver);
      return typeof value === 'function'
        ? (value as (...a: unknown[]) => unknown).bind(target)
        : value;
    },
  });
}

/**
 * A pool whose every query runs as one fixed user (#577 stage 3): for the jobs that have no request, such as the
 * reminder email, which belongs to the owner. With no user (a local run without sign-in) it is the plain pool.
 */
export function userPool(pool: Pool, userId: string | undefined): Pool {
  return userId === undefined ? pool : scopedPool(pool, () => userId);
}

/** Runs `fn` as `userId`: every query of a `scopedPool` inside it uses that user. For the AI tool calls. */
export function runAsUser<T>(userId: string, fn: () => Promise<T>, owner = true): Promise<T> {
  return current.run({ userId, owner }, fn);
}

/**
 * The AI tools run for the user the signed call names (`caller.owner`). A read tool queries the pool, so it runs
 * inside `runAsUser`; a write tool gets a transaction client opened before the call, so the user is set for that
 * transaction only (`set_config(..., true)`).
 * While the role skips row-level security, a call for anyone but the owner is refused, as `userScope` does on /api.
 */
export function toolsAsCaller<
  T extends { access: 'read' | 'write'; run: (...args: never[]) => Promise<unknown> },
>(list: readonly T[], access?: Access): T[] {
  return list.map((tool) => ({
    ...tool,
    run: async (
      input: unknown,
      context: { db: { query: Pool['query'] }; caller: { owner: string } },
    ) => {
      const caller = context.caller.owner;
      const owner = access === undefined || caller === access.ownerUserId;
      if (access && !owner && !access.isolated) {
        throw new HttpError(403, 'This account has no access to this yet');
      }
      const run = tool.run as unknown as (i: unknown, c: unknown) => Promise<unknown>;
      if (tool.access === 'read') return runAsUser(caller, () => run(input, context), owner);
      await context.db.query('SELECT set_config($1, $2, true)', [USER_SETTING, caller]);
      return run(input, context);
    },
  }));
}
