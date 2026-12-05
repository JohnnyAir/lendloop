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
    // Two rows can share an email (an account deleted and re-created in Clerk). Refuse rather
    // than guess which one the operator means; they can use the dashboard to pick the row.
    const matches = await ctx.db
      .query('users')
      .withIndex('by_email', (q) => q.eq('email', normalised))
      .take(2);
    const [user, other] = matches;
    if (user === undefined) throw appError('NOT_FOUND');
    if (other !== undefined) throw appError('CONFLICT');
    await ctx.db.patch('users', user._id, { role });
    console.info(JSON.stringify({ event: 'role_changed', userId: user._id, role }));
    return null;
  },
});
