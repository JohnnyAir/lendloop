import { v } from 'convex/values';
import { roleValidator } from './schema.ts';
import { findUserByIdentity } from './lib/auth.ts';
import { identityMutation, userQuery } from './lib/functions.ts';
import { toProfile } from './model/users.ts';

/**
 * Creates or refreshes the caller's user row from the verified token. Name and email come
 * only from the token; new users always start with the `user` role. Idempotent.
 */
export const ensureCurrent = identityMutation({
  args: {},
  returns: v.id('users'),
  handler: async (ctx) => {
    const { identity } = ctx;
    const profile = toProfile(identity);
    const existing = await findUserByIdentity(ctx, identity);
    if (existing === null) {
      return ctx.db.insert('users', {
        tokenIdentifier: identity.tokenIdentifier,
        ...profile,
        role: 'user',
      });
    }
    const isChanged = existing.firstName !== profile.firstName || existing.email !== profile.email;
    if (isChanged) await ctx.db.patch('users', existing._id, profile);
    return existing._id;
  },
});

/** The caller's own display name, role and Trusted Lender mark. */
export const getCurrent = userQuery({
  args: {},
  returns: v.object({ firstName: v.string(), role: roleValidator, isTrustedLender: v.boolean() }),
  handler: (ctx) => {
    const { firstName, role, trustedLender } = ctx.user;
    return Promise.resolve({ firstName, role, isTrustedLender: trustedLender !== undefined });
  },
});
