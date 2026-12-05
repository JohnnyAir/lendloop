import { v } from 'convex/values';
import { internalMutation } from './_generated/server';
import { roleValidator } from './schema.ts';
import { appError } from './model/errors.ts';
import { parseEmail } from './model/users.ts';

/**
 * Sets a user's role. Internal only: an operator runs it from the CLI or dashboard
 * (`npx convex run admin:setRole '{"email":"…","role":"admin"}'`). No public function can
 * change a role.
 */
export const setRole = internalMutation({
  args: { email: v.string(), role: roleValidator },
  returns: v.null(),
  handler: async (ctx, { email, role }) => {
    const normalised = parseEmail(email);
    if (normalised === null) throw appError('INVALID_INPUT');
    const user = await ctx.db
      .query('users')
      .withIndex('by_email', (q) => q.eq('email', normalised))
      .unique();
    if (user === null) throw appError('NOT_FOUND');
    await ctx.db.patch('users', user._id, { role });
    return null;
  },
});
