// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { internal } from './_generated/api';
import { addDays, toLocalDate } from './model/time.ts';
import { createTest, outcomeOf } from './test.setup.ts';

const today = toLocalDate(Date.now());
const day = (offset: number) => addDays(today, offset);

const PLAN = {
  users: [
    { firstName: 'Priya', email: 'priya.shah.0@example.test' },
    { firstName: 'Tom', email: 'tom.reid.1@example.test' },
  ],
  tools: [
    {
      ownerIndex: 0,
      name: 'Hedge trimmer',
      category: 'garden',
      condition: 'good',
      description: 'Cordless, one battery.',
    },
    {
      ownerIndex: 1,
      name: 'Camping stove',
      category: 'camping',
      condition: 'new',
      description: 'Two burners, gas not included.',
    },
  ],
  requests: [
    {
      toolIndex: 0,
      borrowerIndex: 1,
      startDate: day(-5),
      endDate: day(-2),
      status: 'approved' as const,
    },
    {
      toolIndex: 1,
      borrowerIndex: 0,
      startDate: day(6),
      endDate: day(8),
      status: 'pending' as const,
    },
  ],
};

const countAll = (t: ReturnType<typeof createTest>) =>
  t.run(async (ctx) => ({
    users: (await ctx.db.query('users').collect()).length,
    tools: (await ctx.db.query('tools').collect()).length,
    requests: (await ctx.db.query('borrowRequests').collect()).length,
    events: (await ctx.db.query('automationEvents').collect()).length,
  }));

describe('seed.insert', () => {
  beforeEach(() => {
    vi.stubEnv('LENDLOOP_SEED_ENABLED', 'true');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('given the deployment has not opted in, should refuse and insert nothing', async () => {
    vi.stubEnv('LENDLOOP_SEED_ENABLED', '');
    const t = createTest();

    const actual = {
      outcome: await outcomeOf(t.mutation(internal.seed.insert, PLAN)),
      counts: await countAll(t),
    };
    const expected = { outcome: 'UNKNOWN', counts: { users: 0, tools: 0, requests: 0, events: 0 } };

    expect(actual).toEqual(expected);
  });

  test('given a valid plan, should insert every row and queue no notifications', async () => {
    const t = createTest();

    const actual = {
      result: await t.mutation(internal.seed.insert, PLAN),
      counts: await countAll(t),
    };
    const expected = {
      result: { status: 'seeded', users: 2, tools: 2, requests: 2 },
      counts: { users: 2, tools: 2, requests: 2, events: 0 },
    };

    expect(actual).toEqual(expected);
  });

  test('given a seeded user, should not be able to sign in as a Clerk identity', async () => {
    const t = createTest();
    await t.mutation(internal.seed.insert, PLAN);

    const actual = await t.run(async (ctx) =>
      (await ctx.db.query('users').collect()).map(({ tokenIdentifier, role }) => ({
        tokenIdentifier,
        role,
      })),
    );
    const expected = [
      { tokenIdentifier: 'seed|priya.shah.0@example.test', role: 'user' },
      { tokenIdentifier: 'seed|tom.reid.1@example.test', role: 'user' },
    ];

    expect(actual).toEqual(expected);
  });

  test('given the plan was already inserted, should not insert it again', async () => {
    const t = createTest();
    await t.mutation(internal.seed.insert, PLAN);

    const actual = {
      result: await t.mutation(internal.seed.insert, PLAN),
      counts: await countAll(t),
    };
    const expected = {
      result: { status: 'already_seeded' },
      counts: { users: 2, tools: 2, requests: 2, events: 0 },
    };

    expect(actual).toEqual(expected);
  });

  test('given a plan that breaks an invariant, should reject it with INVALID_INPUT', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const t = createTest();
    const plan = {
      ...PLAN,
      users: [{ firstName: 'Priya', email: 'priya@gmail.com' }, ...PLAN.users.slice(1)],
    };

    const actual = {
      outcome: await outcomeOf(t.mutation(internal.seed.insert, plan)),
      counts: await countAll(t),
    };
    const expected = {
      outcome: 'INVALID_INPUT',
      counts: { users: 0, tools: 0, requests: 0, events: 0 },
    };

    expect(actual).toEqual(expected);
  });
});
