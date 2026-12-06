/**
 * Development seed data. `npm run seed` generates realistic users, tools and requests with
 * Faker and inserts them with `insert`. Internal only, and refused unless the deployment set
 * `LENDLOOP_SEED_ENABLED=true`, so production data can never be mixed with fake profiles.
 */
import { v } from 'convex/values';
import type { Id } from './_generated/dataModel';
import { internalMutation } from './_generated/server';
import { isSeedEnabled } from './env.ts';
import { categoryValidator, conditionValidator, literals } from './schema.ts';
import { appError } from './model/errors.ts';
import {
  checkSeedPlan,
  SEED_REQUEST_STATUSES,
  toSeedState,
  toSeedTokenIdentifier,
} from './model/seed.ts';
import { parseDateRange } from './model/time.ts';
import { parseEmail } from './model/users.ts';

const planValidator = {
  users: v.array(v.object({ firstName: v.string(), email: v.string() })),
  tools: v.array(
    v.object({
      ownerIndex: v.number(),
      name: v.string(),
      category: categoryValidator,
      condition: conditionValidator,
      description: v.string(),
    }),
  ),
  requests: v.array(
    v.object({
      toolIndex: v.number(),
      borrowerIndex: v.number(),
      startDate: v.string(),
      endDate: v.string(),
      status: literals(SEED_REQUEST_STATUSES),
    }),
  ),
};

/**
 * Inserts a seed plan in one transaction. Refused outside an opted-in deployment and when the
 * plan breaks an app invariant; a plan whose first user already exists is not inserted again.
 * Requests are inserted directly, so no notifications are sent for them.
 */
export const insert = internalMutation({
  args: planValidator,
  returns: v.union(
    v.object({
      status: v.literal('seeded'),
      users: v.number(),
      tools: v.number(),
      requests: v.number(),
    }),
    v.object({ status: v.literal('already_seeded') }),
  ),
  handler: async (ctx, plan) => {
    if (!isSeedEnabled()) {
      console.error('Seeding is disabled. Set LENDLOOP_SEED_ENABLED=true on a dev deployment.');
      throw appError('FORBIDDEN');
    }
    const problems = checkSeedPlan(plan);
    if (problems.length > 0) {
      console.error('Seed plan rejected:', problems.slice(0, 10));
      throw appError('INVALID_INPUT');
    }
    const [first] = plan.users;
    const existing =
      first === undefined
        ? null
        : await ctx.db
            .query('users')
            .withIndex('by_token', (q) =>
              q.eq('tokenIdentifier', toSeedTokenIdentifier(first.email)),
            )
            .unique();
    if (existing !== null) return { status: 'already_seeded' as const };

    const now = Date.now();
    const userIds: readonly Id<'users'>[] = await Promise.all(
      plan.users.map(({ firstName, email }) =>
        ctx.db.insert('users', {
          tokenIdentifier: toSeedTokenIdentifier(email),
          firstName: firstName.trim(),
          email: parseEmail(email) ?? email,
          role: 'user',
        }),
      ),
    );
    const userAt = (index: number): Id<'users'> => {
      const id = userIds[index];
      if (id === undefined) throw new Error('Checked plan references a missing user');
      return id;
    };
    const toolIds: readonly Id<'tools'>[] = await Promise.all(
      plan.tools.map(({ ownerIndex, name, category, condition, description }) =>
        ctx.db.insert('tools', {
          ownerId: userAt(ownerIndex),
          name: name.trim(),
          category,
          condition,
          description: description.trim(),
          listing: { status: 'listed' },
          updatedAt: now,
        }),
      ),
    );
    await Promise.all(
      plan.requests.map(({ toolIndex, borrowerIndex, status, ...dates }) => {
        const toolId = toolIds[toolIndex];
        const tool = plan.tools[toolIndex];
        const range = parseDateRange(dates);
        if (toolId === undefined || tool === undefined || range === null) {
          throw new Error('Checked plan references a missing tool or has invalid dates');
        }
        return ctx.db.insert('borrowRequests', {
          toolId,
          ownerId: userAt(tool.ownerIndex),
          borrowerId: userAt(borrowerIndex),
          ...range,
          state: toSeedState({ status, ...range }, now),
        });
      }),
    );
    return {
      status: 'seeded' as const,
      users: userIds.length,
      tools: toolIds.length,
      requests: plan.requests.length,
    };
  },
});
