import type { Auth, UserIdentity } from 'convex/server';
import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { appError } from '../model/errors.ts';

/** The verified identity of the caller, or UNAUTHENTICATED. */
export const requireIdentity = async (ctx: Readonly<{ auth: Auth }>): Promise<UserIdentity> => {
  const identity = await ctx.auth.getUserIdentity();
  if (identity === null) throw appError('UNAUTHENTICATED');
  return identity;
};

/** The caller's user row, matched by token identifier only. */
export const findUserByIdentity = (
  ctx: QueryCtx,
  { tokenIdentifier }: Pick<UserIdentity, 'tokenIdentifier'>,
): Promise<Doc<'users'> | null> =>
  ctx.db
    .query('users')
    .withIndex('by_token', (q) => q.eq('tokenIdentifier', tokenIdentifier))
    .unique();

/**
 * The signed-in caller's user row. A caller whose row does not exist yet (before
 * `users.ensureCurrent`) is treated as signed out.
 */
export const requireUser = async (ctx: QueryCtx): Promise<Doc<'users'>> => {
  const user = await findUserByIdentity(ctx, await requireIdentity(ctx));
  if (user === null) throw appError('UNAUTHENTICATED');
  return user;
};

/** The caller's user row if it holds the admin role now; the role is read on every call. */
export const requireAdmin = async (ctx: QueryCtx): Promise<Doc<'users'>> => {
  const user = await requireUser(ctx);
  if (user.role !== 'admin') throw appError('FORBIDDEN');
  return user;
};
