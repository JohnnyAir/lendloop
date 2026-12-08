// @vitest-environment edge-runtime
import { describe, expect, test } from 'vitest';
import { api, internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import type { Delivery } from './model/delivery.ts';
import type { RequestState } from './model/requests.ts';
import { addDays, toLocalDate } from './model/time.ts';
import { createIdentity, createTest, outcomeOf } from './test.setup.ts';

type Test = ReturnType<typeof createTest>;
type Identity = ReturnType<typeof createIdentity>;

const PAGE = { numItems: 50, cursor: null };
const ALICE = createIdentity();
const BOB = createIdentity({ subject: 'user_bob', givenName: 'Bob', email: 'bob@example.com' });
const ADA = createIdentity({ subject: 'user_ada', givenName: 'Ada', email: 'ada@example.com' });

/** Dates relative to the neighbourhood's real today, because mutations read the clock. */
const today = toLocalDate(Date.now());
const day = (offset: number) => addDays(today, offset);

const TOOL = {
  name: 'Cordless drill',
  category: 'power_tools',
  condition: 'good',
  description: 'Two batteries included.',
} as const;

const signIn = async (t: Test, identity: Identity) => {
  const as = t.withIdentity(identity);
  const userId = await as.mutation(api.users.ensureCurrent, {});
  return { as, userId };
};

/** Alice owns a listed drill, Bob borrows, and Ada is an admin. */
const setup = async () => {
  const t = createTest();
  const alice = await signIn(t, ALICE);
  const bob = await signIn(t, BOB);
  const admin = await signIn(t, ADA);
  await t.mutation(internal.admin.setRole, { email: 'ada@example.com', role: 'admin' });
  const toolId = await alice.as.mutation(api.tools.create, TOOL);
  return { t, alice, bob, admin, toolId };
};

type Setup = Awaited<ReturnType<typeof setup>>;

const insertRequest = (
  { t, alice, bob, toolId }: Setup,
  { from, to, state }: Readonly<{ from: number; to: number; state: RequestState }>,
) =>
  t.run((ctx) =>
    ctx.db.insert('borrowRequests', {
      toolId,
      ownerId: alice.userId,
      borrowerId: bob.userId,
      startDate: day(from),
      endDate: day(to),
      state,
    }),
  );

const insertEvent = (
  t: Test,
  {
    requestId,
    key,
    delivery,
  }: Readonly<{ requestId: Id<'borrowRequests'>; key: string; delivery: Delivery }>,
) =>
  t.run((ctx) =>
    ctx.db.insert('automationEvents', {
      requestId,
      idempotencyKey: key,
      notice: { kind: 'overdue_reminder', date: today },
      delivery,
    }),
  );

const APPROVED: RequestState = { status: 'approved', approvedAt: 0 };

/** Outbox rows about an admin action on a lender, oldest first. */
const readLenderNotices = async (t: Test) =>
  (await t.run((ctx) => ctx.db.query('automationEvents').collect())).filter(
    ({ notice }) => notice.kind === 'listing_removed' || notice.kind === 'trusted_lender_changed',
  );

describe('admin access', () => {
  type Call = (s: Setup, as: Setup['admin']['as'] | Test) => Promise<unknown>;
  const CALLS: readonly (readonly [string, Call])[] = [
    ['removeTool', (s, as) => as.mutation(api.admin.removeTool, { toolId: s.toolId })],
    [
      'listLoans',
      (_s, as) =>
        as.query(api.admin.listLoans, { status: 'approved', asOf: today, paginationOpts: PAGE }),
    ],
    ['listUsers', (_s, as) => as.query(api.admin.listUsers, { paginationOpts: PAGE })],
    [
      'setTrustedLender',
      (s, as) => as.mutation(api.admin.setTrustedLender, { userId: s.alice.userId, trusted: true }),
    ],
    [
      'listAutomationFailures',
      (_s, as) =>
        as.query(api.admin.listAutomationFailures, { status: 'failed', paginationOpts: PAGE }),
    ],
    [
      'listWorkflowFailures',
      (_s, as) => as.query(api.admin.listWorkflowFailures, { paginationOpts: PAGE }),
    ],
  ];

  test.each(CALLS)(
    'given a signed-out caller, %s should answer UNAUTHENTICATED',
    async (_name, call) => {
      const s = await setup();

      const actual = await outcomeOf(call(s, s.t));
      const expected = 'UNAUTHENTICATED';

      expect(actual).toEqual(expected);
    },
  );

  test.each(CALLS)('given a user, %s should answer FORBIDDEN', async (_name, call) => {
    const s = await setup();

    const actual = await outcomeOf(call(s, s.bob.as));
    const expected = 'FORBIDDEN';

    expect(actual).toEqual(expected);
  });

  test.each(CALLS)('given an admin, %s should be allowed', async (_name, call) => {
    const s = await setup();

    const actual = await outcomeOf(call(s, s.admin.as));
    const expected = 'allowed';

    expect(actual).toEqual(expected);
  });

  test('given an admin who was demoted, should deny the next call', async () => {
    const s = await setup();
    await s.t.mutation(internal.admin.setRole, { email: 'ada@example.com', role: 'user' });

    const actual = await outcomeOf(s.admin.as.query(api.admin.listUsers, { paginationOpts: PAGE }));
    const expected = 'FORBIDDEN';

    expect(actual).toEqual(expected);
  });
});

describe('admin.removeTool', () => {
  test('given a listed tool, should record admin_removed by the admin', async () => {
    const s = await setup();
    await s.admin.as.mutation(api.admin.removeTool, { toolId: s.toolId });

    const listing = (await s.t.run((ctx) => ctx.db.get('tools', s.toolId)))?.listing;

    const actual =
      listing?.status === 'removed' ? { by: listing.removedBy, reason: listing.reason } : listing;
    const expected = { by: s.admin.userId, reason: 'admin_removed' };

    expect(actual).toEqual(expected);
  });

  test('given loans in progress and overdue, a pending request and a later loan, should keep the started loans, cancel the rest and notify once for each', async () => {
    const s = await setup();
    const inProgress = await insertRequest(s, { from: -1, to: 1, state: APPROVED });
    const overdue = await insertRequest(s, { from: -9, to: -2, state: APPROVED });
    const later = await insertRequest(s, { from: 5, to: 6, state: APPROVED });
    const pending = await insertRequest(s, { from: 3, to: 4, state: { status: 'pending' } });
    await s.admin.as.mutation(api.admin.removeTool, { toolId: s.toolId });

    const outcomeFor = async (id: Id<'borrowRequests'>) => {
      const row = await s.t.run((ctx) => ctx.db.get('borrowRequests', id));
      const events = await s.t.run((ctx) =>
        ctx.db
          .query('automationEvents')
          .withIndex('by_request', (q) => q.eq('requestId', id))
          .collect(),
      );
      const status =
        row?.state.status === 'cancelled' ? `cancelled:${row.state.reason}` : row?.state.status;
      return { status, notifications: events.length };
    };
    const actual = {
      inProgress: await outcomeFor(inProgress),
      overdue: await outcomeFor(overdue),
      later: await outcomeFor(later),
      pending: await outcomeFor(pending),
    };
    const expected = {
      inProgress: { status: 'approved', notifications: 0 },
      overdue: { status: 'approved', notifications: 0 },
      later: { status: 'cancelled:listing_removed', notifications: 1 },
      pending: { status: 'cancelled:listing_removed', notifications: 1 },
    };

    expect(actual).toEqual(expected);
  });

  test('given an admin removal, should queue one notice to the owner naming only the tool', async () => {
    const s = await setup();
    await s.admin.as.mutation(api.admin.removeTool, { toolId: s.toolId });

    const actual = (await readLenderNotices(s.t)).map(({ requestId, notice }) => ({
      requestId,
      notice,
    }));
    const expected = [
      { requestId: undefined, notice: { kind: 'listing_removed', toolId: s.toolId } },
    ];

    expect(actual).toEqual(expected);
  });

  test('given the owner removing their own tool, should not notify them', async () => {
    const s = await setup();
    await s.alice.as.mutation(api.tools.remove, { toolId: s.toolId });

    const actual = await readLenderNotices(s.t);
    const expected: readonly unknown[] = [];

    expect(actual).toEqual(expected);
  });

  test('given an already removed tool, should answer NOT_FOUND', async () => {
    const s = await setup();
    await s.alice.as.mutation(api.tools.remove, { toolId: s.toolId });

    const actual = await outcomeOf(s.admin.as.mutation(api.admin.removeTool, { toolId: s.toolId }));
    const expected = 'NOT_FOUND';

    expect(actual).toEqual(expected);
  });
});

describe('admin.listLoans', () => {
  test('given returned loans, should list the latest ended first, each as returned', async () => {
    const s = await setup();
    const returned = { status: 'returned', approvedAt: 0, returnedAt: 0 } as const;
    // Inserted first and starting earliest, so only end-date order puts it first.
    const newer = await insertRequest(s, { from: -30, to: -8, state: returned });
    const older = await insertRequest(s, { from: -22, to: -20, state: returned });

    const actual = (
      await s.admin.as.query(api.admin.listLoans, {
        status: 'returned',
        asOf: today,
        paginationOpts: PAGE,
      })
    ).page.map(({ requestId, phase }) => ({ requestId, phase }));
    const expected = [
      { requestId: newer, phase: 'returned' },
      { requestId: older, phase: 'returned' },
    ];

    expect(actual).toEqual(expected);
  });

  test('given current loans, should report upcoming, on-loan and overdue phases', async () => {
    const s = await setup();
    await insertRequest(s, { from: -9, to: -2, state: APPROVED });
    await insertRequest(s, { from: -1, to: 1, state: APPROVED });
    await insertRequest(s, { from: 3, to: 4, state: APPROVED });

    const actual = (
      await s.admin.as.query(api.admin.listLoans, {
        status: 'approved',
        asOf: today,
        paginationOpts: PAGE,
      })
    ).page.map(({ phase }) => phase);
    const expected = ['overdue', 'on_loan', 'upcoming'];

    expect(actual).toEqual(expected);
  });

  test('given a malformed date, should answer INVALID_INPUT', async () => {
    const s = await setup();

    const actual = await outcomeOf(
      s.admin.as.query(api.admin.listLoans, {
        status: 'approved',
        asOf: 'tomorrow',
        paginationOpts: PAGE,
      }),
    );
    const expected = 'INVALID_INPUT';

    expect(actual).toEqual(expected);
  });

  test('given loans in each status, should return only the asked status with exactly the admin fields', async () => {
    const s = await setup();
    const current = await insertRequest(s, { from: -1, to: 1, state: APPROVED });
    await insertRequest(s, {
      from: -9,
      to: -8,
      state: { status: 'returned', approvedAt: 0, returnedAt: 0 },
    });
    await insertRequest(s, { from: 2, to: 3, state: { status: 'pending' } });

    const actual = (
      await s.admin.as.query(api.admin.listLoans, {
        status: 'approved',
        asOf: today,
        paginationOpts: PAGE,
      })
    ).page;
    const expected = [
      {
        requestId: current,
        tool: { name: 'Cordless drill' },
        owner: { firstName: 'Alice' },
        borrower: { firstName: 'Bob' },
        startDate: day(-1),
        endDate: day(1),
        phase: 'on_loan',
        latestActivity: null,
      },
    ];

    expect(actual).toEqual(expected);
  });

  test('given current loans, should list the soonest due first, so overdue loans lead', async () => {
    const s = await setup();
    const dueLater = await insertRequest(s, { from: 4, to: 6, state: APPROVED });
    const overdue = await insertRequest(s, { from: -5, to: -2, state: APPROVED });

    const actual = (
      await s.admin.as.query(api.admin.listLoans, {
        status: 'approved',
        asOf: today,
        paginationOpts: PAGE,
      })
    ).page.map(({ requestId }) => requestId);
    const expected = [overdue, dueLater];

    expect(actual).toEqual(expected);
  });

  test('given several automation events, should report the newest one', async () => {
    const s = await setup();
    const loan = await insertRequest(s, { from: -5, to: -2, state: APPROVED });
    await insertEvent(s.t, {
      requestId: loan,
      key: 'first',
      delivery: { status: 'delivered', attempts: 1, deliveredAt: 0 },
    });
    await insertEvent(s.t, {
      requestId: loan,
      key: 'second',
      delivery: { status: 'failed', attempts: 5, failedAt: 0, errorCode: 'http_5xx' },
    });

    const actual = (
      await s.admin.as.query(api.admin.listLoans, {
        status: 'approved',
        asOf: today,
        paginationOpts: PAGE,
      })
    ).page.map(({ latestActivity }) => latestActivity?.delivery);
    const expected = [{ status: 'failed', at: 0 }];

    expect(actual).toEqual(expected);
  });
});

describe('admin.listUsers', () => {
  test('given users, should return exactly id, first name, role and the Trusted Lender mark, with no email', async () => {
    const s = await setup();

    const actual = (await s.admin.as.query(api.admin.listUsers, { paginationOpts: PAGE })).page;
    const expected = [
      { userId: s.admin.userId, firstName: 'Ada', role: 'admin', isTrustedLender: false },
      { userId: s.bob.userId, firstName: 'Bob', role: 'user', isTrustedLender: false },
      { userId: s.alice.userId, firstName: 'Alice', role: 'user', isTrustedLender: false },
    ];

    expect(actual).toEqual(expected);
  });
});

describe('admin.setTrustedLender', () => {
  const readMark = async (s: Setup) =>
    // Read outside `t.run`, which turns an undefined result into null.
    (await s.t.run((ctx) => ctx.db.get('users', s.alice.userId)))?.trustedLender;

  test('given a lender marked trusted, should show the mark on their tools to every signed-in user', async () => {
    const s = await setup();
    await s.admin.as.mutation(api.admin.setTrustedLender, {
      userId: s.alice.userId,
      trusted: true,
    });

    const actual = (
      await s.bob.as.query(api.tools.list, { asOf: today, paginationOpts: PAGE })
    ).page.map(({ owner }) => owner);
    const expected = [{ firstName: 'Alice', isTrustedLender: true }];

    expect(actual).toEqual(expected);
  });

  test('given a mark set twice, should keep who set it first and when', async () => {
    const s = await setup();
    await s.admin.as.mutation(api.admin.setTrustedLender, {
      userId: s.alice.userId,
      trusted: true,
    });
    const first = await readMark(s);
    await s.admin.as.mutation(api.admin.setTrustedLender, {
      userId: s.alice.userId,
      trusted: true,
    });

    const actual = { first: first?.markedBy, second: await readMark(s) };
    const expected = { first: s.admin.userId, second: first };

    expect(actual).toEqual(expected);
  });

  test('given a trusted lender, should clear the mark', async () => {
    const s = await setup();
    await s.admin.as.mutation(api.admin.setTrustedLender, {
      userId: s.alice.userId,
      trusted: true,
    });
    await s.admin.as.mutation(api.admin.setTrustedLender, {
      userId: s.alice.userId,
      trusted: false,
    });

    const actual = await readMark(s);
    const expected = undefined;

    expect(actual).toEqual(expected);
  });

  test('given a mark set, set again and cleared, should notify the user once per change', async () => {
    const s = await setup();
    const set = (trusted: boolean) =>
      s.admin.as.mutation(api.admin.setTrustedLender, { userId: s.alice.userId, trusted });
    await set(true);
    await set(true);
    await set(false);

    const actual = (await readLenderNotices(s.t)).map(({ notice }) => notice);
    const expected = [
      { kind: 'trusted_lender_changed', userId: s.alice.userId, trusted: true },
      { kind: 'trusted_lender_changed', userId: s.alice.userId, trusted: false },
    ];

    expect(actual).toEqual(expected);
  });

  test('given a user that does not exist, should answer NOT_FOUND', async () => {
    const s = await setup();
    const ghost = await s.t.run(async (ctx) => {
      const id = await ctx.db.insert('users', {
        tokenIdentifier: 'gone',
        firstName: 'Gone',
        email: 'gone@example.com',
        role: 'user',
      });
      await ctx.db.delete('users', id);
      return id;
    });

    const actual = await outcomeOf(
      s.admin.as.mutation(api.admin.setTrustedLender, { userId: ghost, trusted: true }),
    );
    const expected = 'NOT_FOUND';

    expect(actual).toEqual(expected);
  });
});

describe('admin.listAutomationFailures', () => {
  test('given failed lender notices, should name the tool or the user they were about', async () => {
    const s = await setup();
    await s.admin.as.mutation(api.admin.setTrustedLender, {
      userId: s.alice.userId,
      trusted: true,
    });
    await s.admin.as.mutation(api.admin.removeTool, { toolId: s.toolId });
    await s.t.run(async (ctx) => {
      const rows = await ctx.db.query('automationEvents').collect();
      await Promise.all(
        rows.map((row) =>
          ctx.db.patch('automationEvents', row._id, {
            delivery: {
              status: 'failed',
              attempts: 5,
              failedAt: row._creationTime,
              errorCode: 'http_5xx',
            },
          }),
        ),
      );
    });

    const actual = (
      await s.admin.as.query(api.admin.listAutomationFailures, {
        status: 'failed',
        paginationOpts: PAGE,
      })
    ).page.map(({ subject, activity }) => [subject, activity.notice]);
    const expected = [
      [TOOL.name, { kind: 'listing_removed' }],
      ['Alice', { kind: 'trusted_lender_changed', trusted: true }],
    ];

    expect(actual).toEqual(expected);
  });

  test('given failed, claimed and delivered rows, should list only the asked status newest first with codes', async () => {
    const s = await setup();
    const requestId = await insertRequest(s, { from: -5, to: -2, state: APPROVED });
    await insertEvent(s.t, {
      requestId,
      key: 'reminder:a',
      delivery: { status: 'failed', attempts: 5, failedAt: 1_000, errorCode: 'http_5xx' },
    });
    await insertEvent(s.t, {
      requestId,
      key: 'reminder:b',
      delivery: { status: 'failed', attempts: 1, failedAt: 2_000, errorCode: 'http_4xx' },
    });
    await insertEvent(s.t, {
      requestId,
      key: 'reminder:c',
      delivery: { status: 'claimed', attempts: 1, leaseUntil: 3_000 },
    });
    await insertEvent(s.t, {
      requestId,
      key: 'reminder:d',
      delivery: { status: 'delivered', attempts: 1, deliveredAt: 4_000 },
    });

    const failed = await s.admin.as.query(api.admin.listAutomationFailures, {
      status: 'failed',
      paginationOpts: PAGE,
    });
    const claimed = await s.admin.as.query(api.admin.listAutomationFailures, {
      status: 'claimed',
      paginationOpts: PAGE,
    });
    const actual = {
      failed: failed.page,
      claimed: claimed.page.map(({ activity, errorCode }) => ({ activity, errorCode })),
    };
    const reminder = { kind: 'overdue_reminder', date: today };
    const expected = {
      failed: [
        {
          subject: TOOL.name,
          activity: {
            activityId: expect.any(String) as unknown,
            notice: reminder,
            delivery: { status: 'failed', at: 2_000 },
          },
          attempts: 1,
          errorCode: 'http_4xx',
        },
        {
          subject: TOOL.name,
          activity: {
            activityId: expect.any(String) as unknown,
            notice: reminder,
            delivery: { status: 'failed', at: 1_000 },
          },
          attempts: 5,
          errorCode: 'http_5xx',
        },
      ],
      claimed: [
        {
          activity: {
            activityId: expect.any(String) as unknown,
            notice: reminder,
            delivery: { status: 'claimed', at: expect.any(Number) as unknown, leaseUntil: 3_000 },
          },
          errorCode: undefined,
        },
      ],
    };

    expect(actual).toEqual(expected);
  });
});

describe('admin.listWorkflowFailures', () => {
  test('given reported n8n failures, should list them newest first', async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      await ctx.db.insert('workflowFailures', {
        executionId: 'exec-1',
        workflowName: 'Overdue reminders',
        failedNode: 'Send email',
        errorCode: 'SMTP_FAILED',
        occurredAt: 1_000,
      });
      await ctx.db.insert('workflowFailures', {
        executionId: 'exec-2',
        workflowName: 'Request notification',
        failedNode: 'Claim',
        errorCode: 'CONVEX_HTTP_FAILED',
        occurredAt: 2_000,
      });
    });

    const result = await s.admin.as.query(api.admin.listWorkflowFailures, { paginationOpts: PAGE });
    const actual = result.page;
    const expected = [
      {
        failureId: expect.any(String) as unknown,
        executionId: 'exec-2',
        workflowName: 'Request notification',
        failedNode: 'Claim',
        errorCode: 'CONVEX_HTTP_FAILED',
        occurredAt: 2_000,
      },
      {
        failureId: expect.any(String) as unknown,
        executionId: 'exec-1',
        workflowName: 'Overdue reminders',
        failedNode: 'Send email',
        errorCode: 'SMTP_FAILED',
        occurredAt: 1_000,
      },
    ];

    expect(actual).toEqual(expected);
  });
});
