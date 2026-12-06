// @vitest-environment edge-runtime
import { describe, expect, test } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { addDays, toLocalDate, type IsoDate } from './model/time.ts';
import { createIdentity, createTest, outcomeOf } from './test.setup.ts';
import type { Category } from './model/validators.ts';
import { PAGE_SIZE_MAX } from './lib/paging.ts';
import { PUBLIC_RESULTS_MAX, PUBLIC_SCAN_MAX } from './tools.ts';

type Test = ReturnType<typeof createTest>;

const AS_OF = '2027-01-10';
const PAGE = { numItems: 50, cursor: null };
const ALICE = createIdentity();
const BOB = createIdentity({ subject: 'user_bob', givenName: 'Bob', email: 'bob@example.com' });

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

const insertTool = (
  t: Test,
  {
    ownerId,
    name = TOOL.name,
    category = TOOL.category,
    removed = false,
  }: Readonly<{
    ownerId: Id<'users'>;
    name?: string;
    category?: Category;
    removed?: boolean;
  }>,
) =>
  t.run((ctx) =>
    ctx.db.insert('tools', {
      ...TOOL,
      ownerId,
      name,
      category,
      listing: removed
        ? { status: 'removed', removedBy: ownerId, removedAt: 0, reason: 'owner_removed' }
        : { status: 'listed' },
      updatedAt: 0,
    }),
  );

const insertApprovedLoan = (
  t: Test,
  {
    toolId,
    ownerId,
    borrowerId,
    startDate,
    endDate,
  }: Readonly<{
    toolId: Id<'tools'>;
    ownerId: Id<'users'>;
    borrowerId: Id<'users'>;
    startDate: string;
    endDate: string;
  }>,
) =>
  t.run((ctx) =>
    ctx.db.insert('borrowRequests', {
      toolId,
      ownerId,
      borrowerId,
      startDate,
      endDate,
      state: { status: 'approved', approvedAt: 0 },
    }),
  );

const readTool = (t: Test, toolId: Id<'tools'>) => t.run((ctx) => ctx.db.get('tools', toolId));

describe('tools.listPublic', () => {
  test('given listed, removed and on-loan tools, should return exactly the name and category of the available ones', async () => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    const bob = await signIn(t, BOB);
    await insertTool(t, { ownerId: alice.userId, name: 'Hedge trimmer', category: 'garden' });
    await insertTool(t, { ownerId: alice.userId, name: 'Old saw', removed: true });
    const onLoan = await insertTool(t, { ownerId: alice.userId, name: 'Ladder' });
    await insertApprovedLoan(t, {
      toolId: onLoan,
      ownerId: alice.userId,
      borrowerId: bob.userId,
      startDate: '2027-01-09',
      endDate: '2027-01-11',
    });

    const actual = await t.query(api.tools.listPublic, { asOf: AS_OF });
    const expected = { tools: [{ name: 'Hedge trimmer', category: 'garden' }], truncated: false };

    expect(actual).toEqual(expected);
  });

  test.each(['2027-02-30', 'tomorrow', ''])(
    'given the malformed date %j, should reject it with INVALID_INPUT',
    async (asOf) => {
      const t = createTest();

      const actual = await outcomeOf(t.query(api.tools.listPublic, { asOf }));
      const expected = 'INVALID_INPUT';

      expect(actual).toEqual(expected);
    },
  );

  test('given more tools than it scans and the scanned ones all on loan, should return none and say it is truncated', async () => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    const bob = await signIn(t, BOB);
    await t.run(async (ctx) => {
      const ids = await Promise.all(
        Array.from({ length: PUBLIC_SCAN_MAX + 1 }, (_, index) =>
          ctx.db.insert('tools', {
            ...TOOL,
            ownerId: alice.userId,
            name: `Tool ${String(index)}`,
            listing: { status: 'listed' },
            updatedAt: 0,
          }),
        ),
      );
      await Promise.all(
        // The scan reads the newest tools first, so the oldest one is never checked.
        ids.slice(1).map((toolId) =>
          ctx.db.insert('borrowRequests', {
            toolId,
            ownerId: alice.userId,
            borrowerId: bob.userId,
            startDate: AS_OF,
            endDate: AS_OF,
            state: { status: 'approved', approvedAt: 0 },
          }),
        ),
      );
    });

    const actual = await t.query(api.tools.listPublic, { asOf: AS_OF });
    const expected = { tools: [], truncated: true };

    expect(actual).toEqual(expected);
  });

  test('given more available tools than it shows, should return the maximum and say it is truncated', async () => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    await t.run((ctx) =>
      Promise.all(
        Array.from({ length: PUBLIC_RESULTS_MAX + 1 }, (_, index) =>
          ctx.db.insert('tools', {
            ...TOOL,
            ownerId: alice.userId,
            name: `Tool ${String(index)}`,
            listing: { status: 'listed' },
            updatedAt: 0,
          }),
        ),
      ),
    );

    const { tools, truncated } = await t.query(api.tools.listPublic, { asOf: AS_OF });

    const actual = { shown: tools.length, truncated };
    const expected = { shown: 100, truncated: true };

    expect(actual).toEqual(expected);
  });
});

describe('tools.list', () => {
  test('given tools from two owners, should return only the agreed fields, with no owner id or email', async () => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    const bob = await signIn(t, BOB);
    await t.run((ctx) =>
      ctx.db.patch('users', bob.userId, { trustedLender: { markedBy: alice.userId, markedAt: 0 } }),
    );
    const bobsTool = await insertTool(t, { ownerId: bob.userId });

    const { page } = await alice.as.query(api.tools.list, { asOf: AS_OF, paginationOpts: PAGE });

    const actual = page;
    const expected = [
      {
        toolId: bobsTool,
        ...TOOL,
        availability: 'available',
        owner: { firstName: 'Bob', isTrustedLender: true },
        isMine: false,
      },
    ];

    expect(actual).toEqual(expected);
  });

  test('given a category, should return only listed tools in it', async () => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    await insertTool(t, { ownerId: alice.userId, name: 'Drill' });
    await insertTool(t, { ownerId: alice.userId, name: 'Rake', category: 'garden' });
    await insertTool(t, { ownerId: alice.userId, name: 'Hoe', category: 'garden', removed: true });

    const { page } = await alice.as.query(api.tools.list, {
      category: 'garden',
      asOf: AS_OF,
      paginationOpts: PAGE,
    });

    const actual = page.map(({ name, isMine }) => ({ name, isMine }));
    const expected = [{ name: 'Rake', isMine: true }];

    expect(actual).toEqual(expected);
  });

  test('given an overdue loan, should show the tool as overdue', async () => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    const bob = await signIn(t, BOB);
    const toolId = await insertTool(t, { ownerId: alice.userId });
    await insertApprovedLoan(t, {
      toolId,
      ownerId: alice.userId,
      borrowerId: bob.userId,
      startDate: '2027-01-05',
      endDate: '2027-01-09',
    });

    const { page } = await bob.as.query(api.tools.list, { asOf: AS_OF, paginationOpts: PAGE });

    const actual = page.map(({ availability }) => availability);
    const expected = ['overdue'];

    expect(actual).toEqual(expected);
  });
  test('given available only, should leave out tools on loan or overdue and keep the cursor going', async () => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    const bob = await signIn(t, BOB);
    await insertTool(t, { ownerId: alice.userId, name: 'Rake', category: 'garden' });
    const onLoan = await insertTool(t, { ownerId: alice.userId, name: 'Ladder' });
    const overdue = await insertTool(t, { ownerId: alice.userId, name: 'Saw' });
    await insertApprovedLoan(t, {
      toolId: onLoan,
      ownerId: alice.userId,
      borrowerId: bob.userId,
      startDate: '2027-01-09',
      endDate: '2027-01-11',
    });
    await insertApprovedLoan(t, {
      toolId: overdue,
      ownerId: alice.userId,
      borrowerId: bob.userId,
      startDate: '2027-01-05',
      endDate: '2027-01-09',
    });

    const firstPage = await bob.as.query(api.tools.list, {
      availableOnly: true,
      asOf: AS_OF,
      paginationOpts: { numItems: 2, cursor: null },
    });
    const secondPage = await bob.as.query(api.tools.list, {
      availableOnly: true,
      asOf: AS_OF,
      paginationOpts: { numItems: 2, cursor: firstPage.continueCursor },
    });

    const actual = [firstPage, secondPage].map(({ page, isDone }) => ({
      names: page.map(({ name }) => name),
      isDone,
    }));
    const expected = [
      { names: [], isDone: false },
      { names: ['Rake'], isDone: true },
    ];

    expect(actual).toEqual(expected);
  });
});

describe('tools.listMine', () => {
  test("given tools from two owners, should return only the caller's listed tools", async () => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    const bob = await signIn(t, BOB);
    const mine = await insertTool(t, { ownerId: alice.userId, name: 'Mine' });
    await insertTool(t, { ownerId: alice.userId, name: 'Mine, removed', removed: true });
    await insertTool(t, { ownerId: bob.userId, name: 'Not mine' });

    const { page } = await alice.as.query(api.tools.listMine, {
      asOf: AS_OF,
      paginationOpts: PAGE,
    });

    const actual = page;
    const expected = [{ ...TOOL, toolId: mine, name: 'Mine', availability: 'available' }];

    expect(actual).toEqual(expected);
  });
});

describe('tools.create', () => {
  test('given valid fields, should list a trimmed tool owned by the caller', async () => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    const toolId = await alice.as.mutation(api.tools.create, { ...TOOL, name: '  Drill  ' });

    const tool = await readTool(t, toolId);

    const actual = { ownerId: tool?.ownerId, name: tool?.name, listing: tool?.listing };
    const expected = { ownerId: alice.userId, name: 'Drill', listing: { status: 'listed' } };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['a name with a line break', { ...TOOL, name: 'Drill\r\nBcc: x@example.com' }],
    ['a blank description', { ...TOOL, description: '   ' }],
    ['a name over the limit', { ...TOOL, name: 'a'.repeat(81) }],
  ])('given %s, should reject it with INVALID_INPUT', async (_label, fields) => {
    const t = createTest();
    const alice = await signIn(t, ALICE);

    const actual = await outcomeOf(alice.as.mutation(api.tools.create, fields));
    const expected = 'INVALID_INPUT';

    expect(actual).toEqual(expected);
  });

  test('given 20 tools in an hour, should refuse the 21st with RATE_LIMITED but not limit other users', async () => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    const bob = await signIn(t, BOB);
    const outcomes = await Array.from({ length: 21 }).reduce<Promise<readonly string[]>>(
      async (previous) => [
        ...(await previous),
        await outcomeOf(alice.as.mutation(api.tools.create, TOOL)),
      ],
      Promise.resolve([]),
    );

    const actual = {
      allowed: outcomes.filter((outcome) => outcome === 'allowed').length,
      last: outcomes.at(-1),
      otherUser: await outcomeOf(bob.as.mutation(api.tools.create, TOOL)),
    };
    const expected = { allowed: 20, last: 'RATE_LIMITED', otherUser: 'allowed' };

    expect(actual).toEqual(expected);
  });
});

describe('tools.update', () => {
  const EDIT = { ...TOOL, name: 'Hammer drill' };

  test('given the owner, should save the new details', async () => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    const toolId = await insertTool(t, { ownerId: alice.userId });
    await alice.as.mutation(api.tools.update, { toolId, ...EDIT });

    const actual = (await readTool(t, toolId))?.name;
    const expected = 'Hammer drill';

    expect(actual).toEqual(expected);
  });

  test('given another user, should answer NOT_FOUND and leave the tool unchanged', async () => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    const bob = await signIn(t, BOB);
    const toolId = await insertTool(t, { ownerId: alice.userId });

    const actual = {
      outcome: await outcomeOf(bob.as.mutation(api.tools.update, { toolId, ...EDIT })),
      name: (await readTool(t, toolId))?.name,
    };
    const expected = { outcome: 'NOT_FOUND', name: TOOL.name };

    expect(actual).toEqual(expected);
  });

  test('given a removed tool, should answer NOT_FOUND to the owner and keep it removed', async () => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    const toolId = await insertTool(t, { ownerId: alice.userId, removed: true });
    const before = await readTool(t, toolId);

    const actual = {
      outcome: await outcomeOf(alice.as.mutation(api.tools.update, { toolId, ...EDIT })),
      tool: await readTool(t, toolId),
    };
    const expected = { outcome: 'NOT_FOUND', tool: before };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['listing', { listing: { status: 'listed' } }],
    ['ownerId', { ownerId: 'someone' }],
  ])(
    'given an extra %s argument, should reject the call and change nothing',
    async (_name, extra) => {
      const t = createTest();
      const alice = await signIn(t, ALICE);
      const toolId = await insertTool(t, { ownerId: alice.userId });
      const before = await readTool(t, toolId);

      const actual = {
        outcome: await outcomeOf(
          alice.as.mutation(api.tools.update, { toolId, ...EDIT, ...extra }),
        ),
        tool: await readTool(t, toolId),
      };
      const expected = { outcome: 'UNKNOWN', tool: before };

      expect(actual).toEqual(expected);
    },
  );
});

describe('tools.remove', () => {
  const today = (): IsoDate => toLocalDate(Date.now());

  test('given the owner, should soft-delete the listing and record who removed it', async () => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    const toolId = await insertTool(t, { ownerId: alice.userId });
    await alice.as.mutation(api.tools.remove, { toolId });

    const listing = (await readTool(t, toolId))?.listing;

    const actual =
      listing?.status === 'removed' ? { by: listing.removedBy, reason: listing.reason } : listing;
    const expected = { by: alice.userId, reason: 'owner_removed' };

    expect(actual).toEqual(expected);
  });

  test('given another user, should answer NOT_FOUND and keep the tool listed', async () => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    const bob = await signIn(t, BOB);
    const toolId = await insertTool(t, { ownerId: alice.userId });

    const actual = {
      outcome: await outcomeOf(bob.as.mutation(api.tools.remove, { toolId })),
      listing: (await readTool(t, toolId))?.listing,
    };
    const expected = { outcome: 'NOT_FOUND', listing: { status: 'listed' } };

    expect(actual).toEqual(expected);
  });

  test('given an already removed tool, should answer NOT_FOUND and keep the stored listing', async () => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    const toolId = await insertTool(t, { ownerId: alice.userId, removed: true });
    const before = await readTool(t, toolId);

    const actual = {
      outcome: await outcomeOf(alice.as.mutation(api.tools.remove, { toolId })),
      tool: await readTool(t, toolId),
    };
    const expected = { outcome: 'NOT_FOUND', tool: before };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['a loan in progress', -1, 1, 'LOAN_ACTIVE'],
    ['an overdue loan', -5, -2, 'LOAN_ACTIVE'],
    ['a loan starting today', 0, 2, 'LOAN_ACTIVE'],
    ['a loan starting tomorrow', 1, 3, 'allowed'],
  ])('given %s, should answer %s', async (_label, startOffset, endOffset, expected) => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    const bob = await signIn(t, BOB);
    const toolId = await insertTool(t, { ownerId: alice.userId });
    await insertApprovedLoan(t, {
      toolId,
      ownerId: alice.userId,
      borrowerId: bob.userId,
      startDate: addDays(today(), startOffset),
      endDate: addDays(today(), endOffset),
    });

    const actual = await outcomeOf(alice.as.mutation(api.tools.remove, { toolId }));

    expect(actual).toEqual(expected);
  });
});

describe('availability with many approved loans', () => {
  test('given many later bookings made before a loan that is now in progress, should still see the loan', async () => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    const bob = await signIn(t, BOB);
    const toolId = await insertTool(t, { ownerId: alice.userId });
    const today = toLocalDate(Date.now());
    await t.run(async (ctx) => {
      await Promise.all(
        Array.from({ length: 60 }, (_, index) =>
          ctx.db.insert('borrowRequests', {
            toolId,
            ownerId: alice.userId,
            borrowerId: bob.userId,
            startDate: addDays(today, 30 + index),
            endDate: addDays(today, 30 + index),
            state: { status: 'approved', approvedAt: 0 },
          }),
        ),
      );
    });
    await insertApprovedLoan(t, {
      toolId,
      ownerId: alice.userId,
      borrowerId: bob.userId,
      startDate: addDays(today, -1),
      endDate: addDays(today, 1),
    });

    const { page } = await bob.as.query(api.tools.list, { asOf: today, paginationOpts: PAGE });

    const actual = {
      availability: page.map(({ availability }) => availability),
      remove: await outcomeOf(alice.as.mutation(api.tools.remove, { toolId })),
    };
    const expected = { availability: ['on_loan'], remove: 'LOAN_ACTIVE' };

    expect(actual).toEqual(expected);
  });
});

describe('signed-in list paging', () => {
  test('given a page size over the maximum, should return at most the maximum, newest first', async () => {
    const t = createTest();
    const alice = await signIn(t, ALICE);
    await t.run((ctx) =>
      Promise.all(
        Array.from({ length: PAGE_SIZE_MAX + 5 }, (_, index) =>
          ctx.db.insert('tools', {
            ...TOOL,
            ownerId: alice.userId,
            name: `Tool ${String(index)}`,
            listing: { status: 'listed' },
            updatedAt: 0,
          }),
        ),
      ),
    );

    const { page } = await alice.as.query(api.tools.list, {
      asOf: AS_OF,
      paginationOpts: { numItems: 1000, cursor: null },
    });

    const actual = { size: page.length, first: page[0]?.name };
    const expected = { size: PAGE_SIZE_MAX, first: `Tool ${String(PAGE_SIZE_MAX + 4)}` };

    expect(actual).toEqual(expected);
  });
});

describe('availability with many started loans', () => {
  test.each([
    ['eleven unreturned past loans and one today', 'overdue', 'approved'],
    ['eleven returned past loans and one today', 'on_loan', 'returned'],
  ] as const)(
    'given %s, should still answer, with %s',
    async (_label, availability, earlierStatus) => {
      const asOf = '2027-01-12';
      const t = createTest();
      const alice = await signIn(t, ALICE);
      const bob = await signIn(t, BOB);
      const toolId = await insertTool(t, { ownerId: alice.userId });
      // Twelve back-to-back one-day loans from 2027-01-01; the last one is today.
      await t.run((ctx) =>
        Promise.all(
          Array.from({ length: 12 }, (_, index) => {
            const day = `2027-01-${String(index + 1).padStart(2, '0')}`;
            return ctx.db.insert('borrowRequests', {
              toolId,
              ownerId: alice.userId,
              borrowerId: bob.userId,
              startDate: day,
              endDate: day,
              state:
                index < 11 && earlierStatus === 'returned'
                  ? { status: 'returned', approvedAt: 0, returnedAt: 0 }
                  : { status: 'approved', approvedAt: 0 },
            });
          }),
        ),
      );

      const [listed] = (await bob.as.query(api.tools.list, { asOf, paginationOpts: PAGE })).page;

      const actual = {
        availability: listed?.availability,
        publicCount: (await t.query(api.tools.listPublic, { asOf })).tools.length,
      };

      const expected = { availability, publicCount: 0 };

      expect(actual).toEqual(expected);
    },
  );
});

describe('page size lower bound', () => {
  test.each([0, -3, 0.5, Number.NaN])(
    'given a page size of %s, should return a page of one',
    async (numItems) => {
      const t = createTest();
      const alice = await signIn(t, ALICE);
      await insertTool(t, { ownerId: alice.userId, name: 'First' });
      await insertTool(t, { ownerId: alice.userId, name: 'Second' });

      const { page } = await alice.as.query(api.tools.list, {
        asOf: AS_OF,
        paginationOpts: { numItems, cursor: null },
      });

      const actual = page.length;
      const expected = 1;

      expect(actual).toEqual(expected);
    },
  );
});
