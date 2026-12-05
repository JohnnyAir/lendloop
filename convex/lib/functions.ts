/**
 * Function builders for every public Convex function and HTTP endpoint. Each one authenticates
 * before the handler runs, so a new function is denied by default. This is the only module
 * allowed to import the raw `query`, `mutation` and `httpAction` builders (enforced by ESLint).
 */
import { customCtx, customMutation, customQuery } from 'convex-helpers/server/customFunctions';
import { httpAction, mutation, query } from '../_generated/server';
import { requireAdmin, requireIdentity, requireUser } from './auth.ts';
import { errorResponse, readSignedBody } from './webhooks.ts';

/** No authentication. Only for data that is public by design, projected to public fields. */
export const publicQuery = query;

/** A verified identity, which may not have a user row yet. Only for creating that row. */
export const identityMutation = customMutation(
  mutation,
  customCtx(async (ctx) => ({ identity: await requireIdentity(ctx) })),
);

/** A signed-in user with a user row, as `ctx.user`. */
export const userQuery = customQuery(
  query,
  customCtx(async (ctx) => ({ user: await requireUser(ctx) })),
);

/** A signed-in user with a user row, as `ctx.user`. */
export const userMutation = customMutation(
  mutation,
  customCtx(async (ctx) => ({ user: await requireUser(ctx) })),
);

/** A signed-in admin, as `ctx.user`. The role is read from the user row on every call. */
export const adminQuery = customQuery(
  query,
  customCtx(async (ctx) => ({ user: await requireAdmin(ctx) })),
);

/** A signed-in admin, as `ctx.user`. The role is read from the user row on every call. */
export const adminMutation = customMutation(
  mutation,
  customCtx(async (ctx) => ({ user: await requireAdmin(ctx) })),
);

/** What an HTTP endpoint's handler receives as `ctx`. */
export type HttpCtx = Parameters<Parameters<typeof httpAction>[0]>[0];

/**
 * An n8n endpoint. The handler runs only for a request whose signature is valid, that `allow`
 * admits (the rate limit, spent only by signed calls), and whose body `parse` accepts.
 */
export const signedHttpAction = <T>({
  allow,
  parse,
  handle,
}: Readonly<{
  allow: (ctx: HttpCtx) => Promise<boolean>;
  parse: (body: unknown) => T | null;
  handle: (ctx: HttpCtx, input: T) => Promise<Response>;
}>) =>
  httpAction(async (ctx, request) => {
    const signed = await readSignedBody(request, Date.now());
    if (!signed.ok) return signed.response;
    if (!(await allow(ctx))) return errorResponse(429);
    const input = parse(signed.body);
    if (input === null) return errorResponse(400);
    try {
      return await handle(ctx, input);
    } catch (error) {
      // n8n gets the same generic answer as every other failure; the cause is logged here. Our
      // errors carry fixed text, never a body or personal data.
      console.error('n8n endpoint failed', {
        path: new URL(request.url).pathname,
        error: String(error),
      });
      return errorResponse(500);
    }
  });
