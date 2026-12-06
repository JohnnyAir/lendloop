// @vitest-environment edge-runtime
import { describe, expect, test } from 'vitest';
import { api, internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { ACTIVITY_LIMIT } from './lib/activity.ts';
import { PENDING_PER_TOOL_MAX } from './lib/requests.ts';
import { removeListing } from './lib/tools.ts';
import type { RemovalReason, RequestState } from './model/requests.ts';
import { addDays, BOOKING_HORIZON_DAYS, toLocalDate } from './model/time.ts';
import { EXPIRY_BATCH_SIZE } from './requests.ts';
import { createIdentity, createTest, outcomeOf } from './test.setup.ts';

type Test = ReturnType<typeof createTest>;

const PAGE = { numItems: 50, cursor: null };
const ALICE = createIdentity();
const BOB = createIdentity({ subject: 'user_bob', givenName: 'Bob', email: 'bob@example.com' });
const CAROL = createIdentity({
  subject: 'user_carol',
  givenName: 'Carol',
  email: 'carol@example.com',
});

/** Dates relative to the neighbourhood's real today, because mutations read the clock. */
const today = toLocalDate(Date.now());
const day = (offset: number) => addDays(today, offset);

const TOOL = {
  name: 'Cordless drill',
  category: 'power_tools',
  condition: 'good',
  description: 'Two batteries included.',
} as const;

const signIn = async (t: Test, identity: ReturnType<typeof createIdentity>) => {
  const as = t.withIdentity(identity);
  const userId = await as.mutation(api.users.ensureCurrent, {});
  return { as, userId };
};

type User = Awaited<ReturnType<typeof signIn>>;

/** Alice owns a listed drill; Bob and Carol are neighbours. */
const setup = async () => {
  const t = createTest();
  const alice = await signIn(t, ALICE);
  const bob = await signIn(t, BOB);
  const carol = await signIn(t, CAROL);
  const toolId = await alice.as.mutation(api.tools.create, TOOL);
  return { t, alice, bob, carol, toolId };
};

const request = (
  user: User,
  {
    toolId,
    from,
    to,
    note,
  }: Readonly<{ toolId: Id<'tools'>; from: number; to: number; note?: string }>,
) =>
  user.as.mutation(api.requests.create, {
    toolId,
    startDate: day(from),
    endDate: day(to),
    ...(note === undefined ? {} : { note }),
  });

/** A request written straight to the database, for states the API cannot reach today. */
const insertRequest = (
  t: Test,
  {
    toolId,
    owner,
    borrower,
    from,
    to,
    state,
  }: Readonly<{
    toolId: Id<'tools'>;
    owner: User;
    borrower: User;
    from: number;
    to: number;
    state: RequestState;
  }>,
) =>
  t.run((ctx) =>
    ctx.db.insert('borrowRequests', {
      toolId,
      ownerId: owner.userId,
      borrowerId: borrower.userId,
      startDate: day(from),
      endDate: day(to),
      state,
    }),
  );

const APPROVED = { status: 'approved', approvedAt: 0 } as const;
const PENDING = { status: 'pending' } as const;
const APPROVED_EVENT = { status: 'approved' } as const;

const statusOf = async (t: Test, requestId: Id<'borrowRequests'>) =>
  (await t.run((ctx) => ctx.db.get('borrowRequests', requestId)))?.state;

const eventsOf = (t: Test, requestId: Id<'borrowRequests'>) =>
  t.run(async (ctx) =>
    (
      await ctx.db
        .query('automationEvents')
        .withIndex('by_request', (q) => q.eq('requestId', requestId))
        .collect()
    ).map(({ idempotencyKey, notice, delivery }) => ({ idempotencyKey, notice, delivery })),
  );

const keysOf = async (t: Test, requestId: Id<'borrowRequests'>) =>
  (await eventsOf(t, requestId)).map(({ idempotencyKey }) => idempotencyKey);

describe('requests.create', () => {
  test('given a free date range on a neighbour’s tool, should save a pending request with the tool’s owner', async () => {
    const { t, alice, bob, toolId } = await setup();

    const requestId = await request(bob, { toolId, from: 1, to: 2, note: '  For a shelf  ' });

    const actual = await t.run((ctx) => ctx.db.get('borrowRequests', requestId));
    const expected = {
      toolId,
      ownerId: alice.userId,
      borrowerId: bob.userId,
      startDate: day(1),
      endDate: day(2),
      note: 'For a shelf',
      state: PENDING,
    };

    expect(actual).toMatchObject(expected);
  });

  test('given a new request, should enqueue exactly one queued notification for the owner', async () => {
    const { t, bob, toolId } = await setup();

    const requestId = await request(bob, { toolId, from: 1, to: 2 });

    const actual = await eventsOf(t, requestId);
    const expected = [
      {
        idempotencyKey: `notify:${requestId}:pending`,
        notice: { kind: 'request_notification', event: { status: 'pending' } },
        delivery: { status: 'queued', attempts: 0 },
      },
    ];

    expect(actual).toEqual(expected);
  });

  test('given the caller’s own tool, should reject it with FORBIDDEN', async () => {
    const { alice, toolId } = await setup();

    const actual = await outcomeOf(request(alice, { toolId, from: 1, to: 2 }));
    const expected = 'FORBIDDEN';

    expect(actual).toEqual(expected);
  });

  test('given a removed tool, should reject it with NOT_FOUND', async () => {
    const { alice, bob, toolId } = await setup();
    await alice.as.mutation(api.tools.remove, { toolId });

    const actual = await outcomeOf(request(bob, { toolId, from: 1, to: 2 }));
    const expected = 'NOT_FOUND';

    expect(actual).toEqual(expected);
  });

  test.each([
    ['overlap an approved loan', [[3, 6]], 5, 8, 'UNAVAILABLE'],
    ['start the day an approved loan ends', [[3, 6]], 6, 7, 'UNAVAILABLE'],
    ['start the day after an approved loan ends', [[3, 6]], 7, 8, 'allowed'],
    ['end the day before an approved loan starts', [[3, 6]], 1, 2, 'allowed'],
    ['start today while a loan is overdue', [[-5, -1]], 0, 1, 'UNAVAILABLE'],
    ['start tomorrow while a loan is overdue', [[-5, -1]], 1, 2, 'allowed'],
    [
      'overlap the later of two loans',
      [
        [1, 2],
        [5, 6],
      ],
      5,
      6,
      'UNAVAILABLE',
    ],
    [
      'fall between two loans',
      [
        [1, 2],
        [5, 6],
      ],
      3,
      4,
      'allowed',
    ],
    ['end on the day a loan starts', [[3, 6]], 1, 3, 'UNAVAILABLE'],
    [
      'reach a future loan while an earlier loan is overdue',
      [
        [-5, -1],
        [4, 5],
      ],
      0,
      5,
      'UNAVAILABLE',
    ],
  ] as const)(
    'given dates that %s, should answer %s',
    async (_label, loans, from, to, expected) => {
      const { t, alice, bob, carol, toolId } = await setup();
      await Promise.all(
        loans.map(([loanFrom, loanTo]) =>
          insertRequest(t, {
            toolId,
            owner: alice,
            borrower: carol,
            from: loanFrom,
            to: loanTo,
            state: APPROVED,
          }),
        ),
      );

      const actual = await outcomeOf(request(bob, { toolId, from, to }));

      expect(actual).toEqual(expected);
    },
  );

  test('given a borrower with an open request for the tool, should reject a second with DUPLICATE_REQUEST and accept one after the first is declined', async () => {
    const { alice, bob, carol, toolId } = await setup();
    const first = await request(bob, { toolId, from: 1, to: 1 });

    const duplicate = await outcomeOf(request(bob, { toolId, from: 3, to: 3 }));
    const carols = await outcomeOf(request(carol, { toolId, from: 3, to: 3 }));
    await alice.as.mutation(api.requests.decline, { requestId: first });
    const afterDecline = await outcomeOf(request(bob, { toolId, from: 5, to: 5 }));

    const actual = { duplicate, carols, afterDecline };
    const expected = { duplicate: 'DUPLICATE_REQUEST', carols: 'allowed', afterDecline: 'allowed' };

    expect(actual).toEqual(expected);
  });

  test('given a returned loan on the same dates, should allow the request', async () => {
    const { t, alice, bob, carol, toolId } = await setup();
    await insertRequest(t, {
      toolId,
      owner: alice,
      borrower: carol,
      from: 1,
      to: 2,
      state: { status: 'returned', approvedAt: 0, returnedAt: 0 },
    });

    const actual = await outcomeOf(request(bob, { toolId, from: 1, to: 2 }));
    const expected = 'allowed';

    expect(actual).toEqual(expected);
  });

  test.each([
    ['a start in the past', { from: -1, to: 1 }],
    ['an end before the start', { from: 2, to: 1 }],
    ['a loan longer than the maximum', { from: 0, to: 30 }],
    ['a start past the booking horizon', { from: 91, to: 91 }],
    ['a note with a control character', { from: 1, to: 1, note: 'a\u0000b' }],
    ['a note that is too long', { from: 1, to: 1, note: 'x'.repeat(281) }],
  ])('given %s, should reject it with INVALID_INPUT', async (_label, input) => {
    const { bob, toolId } = await setup();

    const actual = await outcomeOf(request(bob, { toolId, ...input }));
    const expected = 'INVALID_INPUT';

    expect(actual).toEqual(expected);
  });

  test.each([
    [PENDING_PER_TOOL_MAX - 1, 'allowed'],
    [PENDING_PER_TOOL_MAX, 'REQUEST_LIMIT'],
  ])(
    'given a tool with %i pending requests from others, should answer %s',
    async (count, expected) => {
      const { t, alice, bob, toolId } = await setup();
      await t.run((ctx) =>
        Promise.all(
          Array.from({ length: count }, async (_, index) => {
            const borrowerId = await ctx.db.insert('users', {
              tokenIdentifier: `issuer|borrower${String(index)}`,
              firstName: 'Neighbour',
              email: `n${String(index)}@example.com`,
              role: 'user',
            });
            return ctx.db.insert('borrowRequests', {
              toolId,
              ownerId: alice.userId,
              borrowerId,
              startDate: day(1),
              endDate: day(1),
              state: PENDING,
            });
          }),
        ),
      );

      const actual = await outcomeOf(request(bob, { toolId, from: 2, to: 2 }));

      expect(actual).toEqual(expected);
    },
  );

  test('given a borrower over the hourly request limit, should reject the next with RATE_LIMITED and leave others unaffected', async () => {
    const { t, alice, bob, carol, toolId } = await setup();
    const otherTools = await t.run((ctx) =>
      Promise.all(
        Array.from({ length: 10 }, () =>
          ctx.db.insert('tools', {
            ...TOOL,
            ownerId: alice.userId,
            listing: { status: 'listed' },
            updatedAt: 0,
          }),
        ),
      ),
    );
    await otherTools.reduce<Promise<unknown>>(
      (previous, otherTool) =>
        previous.then(() => request(bob, { toolId: otherTool, from: 1, to: 1 })),
      Promise.resolve(),
    );

    const actual = {
      bob: await outcomeOf(request(bob, { toolId, from: 1, to: 1 })),
      carol: await outcomeOf(request(carol, { toolId, from: 1, to: 1 })),
    };
    const expected = { bob: 'RATE_LIMITED', carol: 'allowed' };

    expect(actual).toEqual(expected);
  });
});

type Action = 'approve' | 'decline' | 'cancel' | 'markReturned';
type Role = 'owner' | 'borrower' | 'stranger';

describe('who may act on a request', () => {
  const MATRIX: readonly (readonly [Action, RequestState, Role, string])[] = [
    ['approve', PENDING, 'owner', 'allowed'],
    ['approve', PENDING, 'borrower', 'FORBIDDEN'],
    ['approve', PENDING, 'stranger', 'NOT_FOUND'],
    ['decline', PENDING, 'owner', 'allowed'],
    ['decline', PENDING, 'borrower', 'FORBIDDEN'],
    ['decline', PENDING, 'stranger', 'NOT_FOUND'],
    ['cancel', PENDING, 'owner', 'FORBIDDEN'],
    ['cancel', PENDING, 'borrower', 'allowed'],
    ['cancel', PENDING, 'stranger', 'NOT_FOUND'],
    ['markReturned', APPROVED, 'owner', 'allowed'],
    ['markReturned', APPROVED, 'borrower', 'FORBIDDEN'],
    ['markReturned', APPROVED, 'stranger', 'NOT_FOUND'],
  ];

  test.each(MATRIX)(
    'given %s on a %o request by the %s, should answer %s',
    async (action, state, role, expected) => {
      const { t, alice, bob, carol, toolId } = await setup();
      const requestId = await insertRequest(t, {
        toolId,
        owner: alice,
        borrower: bob,
        from: 1,
        to: 2,
        state,
      });
      const caller = { owner: alice, borrower: bob, stranger: carol }[role];

      const actual = await outcomeOf(caller.as.mutation(api.requests[action], { requestId }));

      expect(actual).toEqual(expected);
    },
  );

  test('given a stranger, should leave the request and the outbox unchanged', async () => {
    const { t, alice, bob, carol, toolId } = await setup();
    const requestId = await insertRequest(t, {
      toolId,
      owner: alice,
      borrower: bob,
      from: 1,
      to: 2,
      state: PENDING,
    });
    await Promise.all(
      (['approve', 'decline', 'cancel'] as const).map((action) =>
        outcomeOf(carol.as.mutation(api.requests[action], { requestId })),
      ),
    );

    const actual = { state: await statusOf(t, requestId), events: await keysOf(t, requestId) };
    const expected = { state: PENDING, events: [] };

    expect(actual).toEqual(expected);
  });
});

describe('request transitions', () => {
  test.each([
    [
      'approving a declined request',
      'approve',
      { status: 'declined', declinedAt: 0, reason: 'owner' },
    ],
    ['marking a pending request returned', 'markReturned', PENDING],
    ['declining an approved loan', 'decline', APPROVED],
    ['cancelling an approved loan', 'cancel', APPROVED],
    [
      'marking a returned loan returned again',
      'markReturned',
      { status: 'returned', approvedAt: 0, returnedAt: 0 },
    ],
  ] as const)('given %s, should reject it with CONFLICT', async (_label, action, state) => {
    const { t, alice, bob, toolId } = await setup();
    const requestId = await insertRequest(t, {
      toolId,
      owner: alice,
      borrower: bob,
      from: 1,
      to: 2,
      state,
    });
    const caller = action === 'cancel' ? bob : alice;

    const actual = await outcomeOf(caller.as.mutation(api.requests[action], { requestId }));
    const expected = 'CONFLICT';

    expect(actual).toEqual(expected);
  });

  test.each([
    ['decline', 'owner', { status: 'declined', reason: 'owner' }, 'declined:owner'],
    ['cancel', 'borrower', { status: 'cancelled', reason: 'borrower' }, 'cancelled:borrower'],
  ] as const)(
    'given a %s by the %s, should save the new state and enqueue one notification',
    async (action, role, state, suffix) => {
      const { t, bob, alice, toolId } = await setup();
      const requestId = await request(bob, { toolId, from: 1, to: 2 });
      const caller = role === 'owner' ? alice : bob;

      await caller.as.mutation(api.requests[action], { requestId });

      const actual = { state: await statusOf(t, requestId), keys: await keysOf(t, requestId) };
      const expected = {
        state: expect.objectContaining(state) as unknown,
        keys: [`notify:${requestId}:pending`, `notify:${requestId}:${suffix}`],
      };

      expect(actual).toEqual(expected);
    },
  );

  test('given an approved loan marked returned, should keep its approval time and enqueue one notification', async () => {
    const { t, alice, bob, toolId } = await setup();
    const requestId = await request(bob, { toolId, from: 0, to: 1 });
    await alice.as.mutation(api.requests.approve, { requestId });
    const approved = await statusOf(t, requestId);

    await alice.as.mutation(api.requests.markReturned, { requestId });

    const state = await statusOf(t, requestId);
    const actual = {
      status: state?.status,
      approvedAt: state && 'approvedAt' in state ? state.approvedAt : undefined,
      keys: await keysOf(t, requestId),
    };
    const expected = {
      status: 'returned',
      approvedAt: approved && 'approvedAt' in approved ? approved.approvedAt : 'missing',
      keys: [
        `notify:${requestId}:pending`,
        `notify:${requestId}:approved`,
        `notify:${requestId}:returned`,
      ],
    };

    expect(actual).toEqual(expected);
  });
});

describe('requests.approve', () => {
  test.each([
    ['started yesterday', -1, 'EXPIRED'],
    ['starts today', 0, 'allowed'],
  ])('given a pending request that %s, should answer %s', async (_label, from, expected) => {
    const { t, alice, bob, toolId } = await setup();
    const requestId = await insertRequest(t, {
      toolId,
      owner: alice,
      borrower: bob,
      from,
      to: 2,
      state: PENDING,
    });

    const actual = await outcomeOf(alice.as.mutation(api.requests.approve, { requestId }));

    expect(actual).toEqual(expected);
  });

  test('given two overlapping requests, should approve the first and reject the second, already declined as an overlap', async () => {
    const { alice, bob, carol, toolId } = await setup();
    const first = await request(bob, { toolId, from: 1, to: 3 });
    const second = await request(carol, { toolId, from: 3, to: 4 });

    const actual = {
      first: await outcomeOf(alice.as.mutation(api.requests.approve, { requestId: first })),
      second: await outcomeOf(alice.as.mutation(api.requests.approve, { requestId: second })),
    };
    const expected = { first: 'allowed', second: 'CONFLICT' };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['an approved loan on the same dates', 2, 3],
    ['an overdue loan, which blocks until it is returned', -4, -1],
  ])(
    'given a pending request that overlaps %s, should reject it with UNAVAILABLE',
    async (_label, loanFrom, loanTo) => {
      const { t, alice, bob, carol, toolId } = await setup();
      const requestId = await insertRequest(t, {
        toolId,
        owner: alice,
        borrower: bob,
        from: 0,
        to: 3,
        state: PENDING,
      });
      await insertRequest(t, {
        toolId,
        owner: alice,
        borrower: carol,
        from: loanFrom,
        to: loanTo,
        state: APPROVED,
      });

      const actual = await outcomeOf(alice.as.mutation(api.requests.approve, { requestId }));
      const expected = 'UNAVAILABLE';

      expect(actual).toEqual(expected);
    },
  );

  test('given other pending requests, should decline only the overlapping ones, each with one notification', async () => {
    const { t, alice, bob, carol, toolId } = await setup();
    const approved = await request(bob, { toolId, from: 3, to: 5 });
    const pendingFor = (from: number, to: number) =>
      insertRequest(t, { toolId, owner: alice, borrower: carol, from, to, state: PENDING });
    const overlapping = await pendingFor(5, 7);
    const endsOnFirstDay = await pendingFor(1, 3);
    const before = await pendingFor(1, 2);
    const after = await pendingFor(6, 8);

    await alice.as.mutation(api.requests.approve, { requestId: approved });

    const actual = {
      overlapping: (await statusOf(t, overlapping))?.status,
      overlappingKeys: await keysOf(t, overlapping),
      endsOnFirstDay: (await statusOf(t, endsOnFirstDay))?.status,
      before: (await statusOf(t, before))?.status,
      after: (await statusOf(t, after))?.status,
      approvedKeys: await keysOf(t, approved),
    };
    const expected = {
      overlapping: 'declined',
      overlappingKeys: [`notify:${overlapping}:declined:overlap`],
      endsOnFirstDay: 'declined',
      before: 'pending',
      after: 'pending',
      approvedKeys: [`notify:${approved}:pending`, `notify:${approved}:approved`],
    };

    expect(actual).toEqual(expected);
  });
});

/** Removes the drill as its owner, or as an admin through the shared helper. */
const removeAs = (
  t: Test,
  { reason, toolId, by }: Readonly<{ reason: RemovalReason; toolId: Id<'tools'>; by: User }>,
) =>
  reason === 'owner_removed'
    ? by.as.mutation(api.tools.remove, { toolId })
    : t.run(async (ctx) => {
        const tool = await ctx.db.get('tools', toolId);
        if (tool === null) throw new Error('missing tool');
        const now = Date.now();
        await removeListing(ctx, {
          tool,
          removedBy: by.userId,
          reason,
          now,
          asOf: toLocalDate(now),
        });
      });

describe('listing removal cascade', () => {
  test.each(['owner_removed', 'admin_removed'] as const)(
    'given %s, should cancel pending requests and future loans as listing_removed, each with one notification',
    async (reason) => {
      const { t, alice, bob, carol, toolId } = await setup();
      const pending = await request(bob, { toolId, from: 1, to: 2 });
      const future = await insertRequest(t, {
        toolId,
        owner: alice,
        borrower: carol,
        from: 5,
        to: 6,
        state: APPROVED,
      });
      const declined = await insertRequest(t, {
        toolId,
        owner: alice,
        borrower: carol,
        from: 1,
        to: 1,
        state: { status: 'declined', declinedAt: 0, reason: 'owner' },
      });

      await removeAs(t, { reason, toolId, by: alice });

      const actual = {
        pending: await statusOf(t, pending),
        pendingKeys: await keysOf(t, pending),
        future: await statusOf(t, future),
        futureKeys: await keysOf(t, future),
        declined: (await statusOf(t, declined))?.status,
        declinedKeys: await keysOf(t, declined),
      };
      const cancelled = expect.objectContaining({
        status: 'cancelled',
        reason: 'listing_removed',
      }) as unknown;
      const expected = {
        pending: cancelled,
        pendingKeys: [`notify:${pending}:pending`, `notify:${pending}:cancelled:listing_removed`],
        future: cancelled,
        futureKeys: [`notify:${future}:cancelled:listing_removed`],
        declined: 'declined',
        declinedKeys: [],
      };

      expect(actual).toEqual(expected);
    },
  );

  test.each([
    ['started yesterday', -1],
    ['starts today', 0],
  ])(
    'given a loan that %s, should refuse the owner with LOAN_ACTIVE and let an admin remove the tool, keeping the loan',
    async (_label, from) => {
      const { t, alice, bob, carol, toolId } = await setup();
      const loan = await insertRequest(t, {
        toolId,
        owner: alice,
        borrower: bob,
        from,
        to: 1,
        state: APPROVED,
      });

      const owner = await outcomeOf(alice.as.mutation(api.tools.remove, { toolId }));
      await removeAs(t, { reason: 'admin_removed', toolId, by: carol });

      const actual = {
        owner,
        listing: (await t.run((ctx) => ctx.db.get('tools', toolId)))?.listing.status,
        loan: await statusOf(t, loan),
        loanKeys: await keysOf(t, loan),
      };
      const expected = { owner: 'LOAN_ACTIVE', listing: 'removed', loan: APPROVED, loanKeys: [] };

      expect(actual).toEqual(expected);
    },
  );
});

describe('requests.expirePending', () => {
  test('given pending requests that started yesterday or start today, should cancel only the past ones as expired', async () => {
    const { t, alice, bob, toolId } = await setup();
    const yesterday = await insertRequest(t, {
      toolId,
      owner: alice,
      borrower: bob,
      from: -1,
      to: 1,
      state: PENDING,
    });
    const startsToday = await insertRequest(t, {
      toolId,
      owner: alice,
      borrower: bob,
      from: 0,
      to: 1,
      state: PENDING,
    });
    const approvedPast = await insertRequest(t, {
      toolId,
      owner: alice,
      borrower: bob,
      from: -3,
      to: -2,
      state: APPROVED,
    });

    await t.mutation(internal.requests.expirePending, {});

    const actual = {
      yesterday: await statusOf(t, yesterday),
      yesterdayKeys: await keysOf(t, yesterday),
      startsToday: await statusOf(t, startsToday),
      approvedPast: await statusOf(t, approvedPast),
    };
    const expected = {
      yesterday: expect.objectContaining({ status: 'cancelled', reason: 'expired' }) as unknown,
      yesterdayKeys: [`notify:${yesterday}:cancelled:expired`],
      startsToday: PENDING,
      approvedPast: APPROVED,
    };

    expect(actual).toEqual(expected);
  });

  test('given more stale requests than one batch, should expire them all through follow-up runs', async () => {
    const { t, alice, bob, toolId } = await setup();
    await Promise.all(
      Array.from({ length: EXPIRY_BATCH_SIZE + 1 }, () =>
        insertRequest(t, { toolId, owner: alice, borrower: bob, from: -1, to: 0, state: PENDING }),
      ),
    );

    await t.mutation(internal.requests.expirePending, {});
    await t.finishAllScheduledFunctions(() => undefined);

    const actual = await t.run(
      async (ctx) =>
        (
          await ctx.db
            .query('borrowRequests')
            .withIndex('by_status_start', (q) => q.eq('state.status', 'pending'))
            .collect()
        ).length,
    );
    const expected = 0;

    expect(actual).toEqual(expected);
  });
});

const keysOfView = (view: object) => Object.keys(view).toSorted();

describe('requests.listMine and requests.listIncoming', () => {
  test('given requests between several neighbours, should show each caller only their own side, with exact fields', async () => {
    const { alice, bob, carol, toolId } = await setup();
    const bobs = await request(bob, { toolId, from: 1, to: 2, note: 'Shelf' });
    await request(carol, { toolId, from: 3, to: 4 });
    const carolsTool = await carol.as.mutation(api.tools.create, { ...TOOL, name: 'Ladder' });
    const fromAlice = await request(alice, { toolId: carolsTool, from: 1, to: 1 });

    const bobMine = (await bob.as.query(api.requests.listMine, { paginationOpts: PAGE })).page;
    const bobIncoming = (await bob.as.query(api.requests.listIncoming, { paginationOpts: PAGE }))
      .page;
    const aliceIncoming = (
      await alice.as.query(api.requests.listIncoming, { paginationOpts: PAGE })
    ).page;
    const carolIncoming = (
      await carol.as.query(api.requests.listIncoming, { paginationOpts: PAGE })
    ).page;

    const actual = {
      bobMine,
      bobIncoming,
      aliceIncoming: aliceIncoming.map(({ borrower }) => borrower.firstName),
      aliceIncomingKeys: aliceIncoming.map(keysOfView),
      carolIncoming: carolIncoming.map(({ requestId }) => requestId),
    };
    const expected = {
      bobMine: [
        {
          requestId: bobs,
          tool: { name: TOOL.name, category: TOOL.category },
          startDate: day(1),
          endDate: day(2),
          note: 'Shelf',
          state: PENDING,
          owner: { firstName: 'Alice' },
          latestActivity: {
            activityId: expect.any(String) as unknown,
            notice: { kind: 'request_notification', event: PENDING, recipient: 'owner' },
            delivery: { status: 'queued', at: expect.any(Number) as unknown },
          },
        },
      ],
      bobIncoming: [],
      aliceIncoming: ['Carol', 'Bob'],
      aliceIncomingKeys: [
        ['borrower', 'endDate', 'latestActivity', 'requestId', 'startDate', 'state', 'tool'],
        [
          'borrower',
          'endDate',
          'latestActivity',
          'note',
          'requestId',
          'startDate',
          'state',
          'tool',
        ],
      ],
      carolIncoming: [fromAlice],
    };

    expect(actual).toEqual(expected);
  });

  test('given a request on a tool that was later removed, should still list it with the tool name', async () => {
    const { alice, bob, toolId } = await setup();
    await request(bob, { toolId, from: 1, to: 2 });
    await alice.as.mutation(api.tools.remove, { toolId });

    const [actual] = (await bob.as.query(api.requests.listMine, { paginationOpts: PAGE })).page;
    const expected = {
      tool: { name: TOOL.name, category: TOOL.category },
      state: expect.objectContaining({ status: 'cancelled', reason: 'listing_removed' }) as unknown,
    };

    expect(actual).toMatchObject(expected);
  });
});

describe('requests.bookedRanges', () => {
  test('given loans in progress, upcoming, returned and pending, should return only the blocked dates from today', async () => {
    const { t, alice, bob, carol, toolId } = await setup();
    const loan = (from: number, to: number, state: RequestState) =>
      insertRequest(t, { toolId, owner: alice, borrower: carol, from, to, state });
    await loan(-6, -4, APPROVED);
    await loan(-3, -1, APPROVED);
    await loan(3, 4, APPROVED);
    await loan(6, 7, PENDING);
    await loan(8, 9, { status: 'returned', approvedAt: 0, returnedAt: 0 });

    const actual = await bob.as.query(api.requests.bookedRanges, { toolId, asOf: today });
    const expected = [
      { startDate: day(-6), endDate: today },
      { startDate: day(3), endDate: day(4) },
    ];

    expect(actual).toEqual(expected);
  });

  test('given a loan due after today, should keep its own end date', async () => {
    const { t, alice, bob, carol, toolId } = await setup();
    await insertRequest(t, {
      toolId,
      owner: alice,
      borrower: carol,
      from: -1,
      to: 2,
      state: APPROVED,
    });

    const actual = await bob.as.query(api.requests.bookedRanges, { toolId, asOf: today });
    const expected = [{ startDate: day(-1), endDate: day(2) }];

    expect(actual).toEqual(expected);
  });

  test('given more upcoming loans than the booking horizon allows, should cap the read', async () => {
    const { t, alice, bob, carol, toolId } = await setup();
    await Promise.all(
      Array.from({ length: BOOKING_HORIZON_DAYS + 1 }, (_, index) =>
        insertRequest(t, {
          toolId,
          owner: alice,
          borrower: carol,
          from: index + 1,
          to: index + 1,
          state: APPROVED,
        }),
      ),
    );

    const ranges = await bob.as.query(api.requests.bookedRanges, { toolId, asOf: today });
    const actual = { count: ranges.length, first: ranges[0] };
    const expected = {
      count: BOOKING_HORIZON_DAYS,
      first: { startDate: day(1), endDate: day(1) },
    };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['a removed tool', 'NOT_FOUND'],
    ['a malformed date', 'INVALID_INPUT'],
  ] as const)('given %s, should reject it with %s', async (label, expected) => {
    const { alice, bob, toolId } = await setup();
    if (label === 'a removed tool') await alice.as.mutation(api.tools.remove, { toolId });

    const actual = await outcomeOf(
      bob.as.query(api.requests.bookedRanges, {
        toolId,
        asOf: label === 'a malformed date' ? 'tomorrow' : today,
      }),
    );

    expect(actual).toEqual(expected);
  });
});

describe('requests.activity', () => {
  /** Bob's request on Alice's drill, approved, with its two notifications and a failed reminder. */
  const withActivity = async () => {
    const s = await setup();
    const requestId = await request(s.bob, { toolId: s.toolId, from: 1, to: 2 });
    await s.alice.as.mutation(api.requests.approve, { requestId });
    await s.t.run(async (ctx) => {
      await ctx.db.insert('automationEvents', {
        requestId,
        idempotencyKey: `reminder:${requestId}:${day(3)}`,
        notice: { kind: 'overdue_reminder', date: day(3) },
        delivery: { status: 'failed', attempts: 5, failedAt: 9_000, errorCode: 'http_5xx' },
      });
    });
    return { ...s, requestId };
  };

  test('given a party, should list the request’s activity newest first without codes or keys', async () => {
    const { bob, requestId } = await withActivity();

    const actual = await bob.as.query(api.requests.activity, { requestId });
    const expected = {
      truncated: false,
      entries: [
        {
          activityId: expect.any(String) as unknown,
          notice: { kind: 'overdue_reminder', date: day(3) },
          delivery: { status: 'failed', at: 9_000 },
        },
        {
          activityId: expect.any(String) as unknown,
          notice: { kind: 'request_notification', event: APPROVED_EVENT, recipient: 'borrower' },
          delivery: { status: 'queued', at: expect.any(Number) as unknown },
        },
        {
          activityId: expect.any(String) as unknown,
          notice: { kind: 'request_notification', event: PENDING, recipient: 'owner' },
          delivery: { status: 'queued', at: expect.any(Number) as unknown },
        },
      ],
    };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['the owner', 'alice', 'allowed'],
    ['the borrower', 'bob', 'allowed'],
    ['a neighbour who is not a party', 'carol', 'NOT_FOUND'],
  ] as const)('given %s, should answer %s', async (_label, who, expected) => {
    const s = await withActivity();

    const actual = await outcomeOf(
      s[who].as.query(api.requests.activity, { requestId: s.requestId }),
    );

    expect(actual).toEqual(expected);
  });

  test('given an admin who is not a party, should allow reading the activity', async () => {
    const s = await withActivity();
    await s.t.mutation(internal.admin.setRole, { email: 'carol@example.com', role: 'admin' });

    const actual = (await s.carol.as.query(api.requests.activity, { requestId: s.requestId }))
      .entries.length;
    const expected = 3;

    expect(actual).toEqual(expected);
  });

  test('given exactly ACTIVITY_LIMIT rows, should return them all and not claim any are left out', async () => {
    const { t, bob, requestId } = await withActivity();
    await t.run(async (ctx) => {
      await Promise.all(
        // withActivity already wrote 3 rows.
        Array.from({ length: ACTIVITY_LIMIT - 3 }, (_, index) =>
          ctx.db.insert('automationEvents', {
            requestId,
            idempotencyKey: `reminder:${requestId}:${day(10 + index)}`,
            notice: { kind: 'overdue_reminder', date: day(10 + index) },
            delivery: { status: 'delivered', attempts: 1, deliveredAt: index },
          }),
        ),
      );
    });

    const activity = await bob.as.query(api.requests.activity, { requestId });
    const actual = { count: activity.entries.length, truncated: activity.truncated };
    const expected = { count: ACTIVITY_LIMIT, truncated: false };

    expect(actual).toEqual(expected);
  });

  test('given more rows than the limit, should return the newest ACTIVITY_LIMIT and say older ones exist', async () => {
    const { t, bob, requestId } = await withActivity();
    await t.run(async (ctx) => {
      await Promise.all(
        Array.from({ length: ACTIVITY_LIMIT }, (_, index) =>
          ctx.db.insert('automationEvents', {
            requestId,
            idempotencyKey: `reminder:${requestId}:${day(10 + index)}`,
            notice: { kind: 'overdue_reminder', date: day(10 + index) },
            delivery: { status: 'delivered', attempts: 1, deliveredAt: index },
          }),
        ),
      );
    });

    const activity = await bob.as.query(api.requests.activity, { requestId });
    const actual = {
      count: activity.entries.length,
      truncated: activity.truncated,
      newest: activity.entries[0]?.notice,
    };
    const expected = {
      count: ACTIVITY_LIMIT,
      truncated: true,
      newest: { kind: 'overdue_reminder', date: day(10 + ACTIVITY_LIMIT - 1) },
    };

    expect(actual).toEqual(expected);
  });

  test('given a demoted admin who is not a party, should answer NOT_FOUND', async () => {
    const s = await withActivity();
    await s.t.mutation(internal.admin.setRole, { email: 'carol@example.com', role: 'admin' });
    await s.t.mutation(internal.admin.setRole, { email: 'carol@example.com', role: 'user' });

    const actual = await outcomeOf(
      s.carol.as.query(api.requests.activity, { requestId: s.requestId }),
    );
    const expected = 'NOT_FOUND';

    expect(actual).toEqual(expected);
  });
});

describe('latestActivity on the request lists', () => {
  test('given one request with several rows and one with none, should show the newest row and null', async () => {
    const { t, alice, bob, carol, toolId } = await setup();
    const busy = await request(bob, { toolId, from: 1, to: 2 });
    await alice.as.mutation(api.requests.approve, { requestId: busy });
    await t.run(async (ctx) => {
      await ctx.db.insert('automationEvents', {
        requestId: busy,
        idempotencyKey: `reminder:${busy}:${day(3)}`,
        notice: { kind: 'overdue_reminder', date: day(3) },
        delivery: { status: 'delivered', attempts: 1, deliveredAt: 7_000 },
      });
    });
    const quiet = await insertRequest(t, {
      toolId,
      owner: alice,
      borrower: carol,
      from: 5,
      to: 6,
      state: PENDING,
    });

    const latestOf = (
      page: readonly { requestId: Id<'borrowRequests'>; latestActivity: unknown }[],
    ) => Object.fromEntries(page.map((row) => [row.requestId, row.latestActivity]));
    const incoming = latestOf(
      (await alice.as.query(api.requests.listIncoming, { paginationOpts: PAGE })).page,
    );
    const mine = latestOf(
      (await bob.as.query(api.requests.listMine, { paginationOpts: PAGE })).page,
    );
    const newest = {
      activityId: expect.any(String) as unknown,
      notice: { kind: 'overdue_reminder', date: day(3) },
      delivery: { status: 'delivered', at: 7_000 },
    };
    const actual = {
      incomingBusy: incoming[busy],
      incomingQuiet: incoming[quiet],
      mineBusy: mine[busy],
    };
    const expected = { incomingBusy: newest, incomingQuiet: null, mineBusy: newest };

    expect(actual).toEqual(expected);
  });
});
