/**
 * Function builders for every public Convex function. Each one authenticates before the
 * handler runs, so a new function is denied by default. This is the only module allowed to
 * import the raw `query` and `mutation` builders (enforced by ESLint).
 */
import { customCtx, customMutation, customQuery } from 'convex-helpers/server/customFunctions';
import { mutation, query } from '../_generated/server';
import { requireAdmin, requireIdentity, requireUser } from './auth.ts';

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
