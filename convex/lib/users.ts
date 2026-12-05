import type { Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';

/** A party's first name: the only detail one user sees of another. */
export const firstNameOf = async (
  ctx: QueryCtx,
  userId: Id<'users'>,
): Promise<{ firstName: string }> => {
  const user = await ctx.db.get('users', userId);
  // Users are never deleted, so a missing party means corrupt data.
  if (user === null) throw new Error('Party not found');
  return { firstName: user.firstName };
};
