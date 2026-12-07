// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { enqueueEvent, enqueueNotification } from './lib/requests.ts';
import { LEASE_MS, type Delivery } from './model/delivery.ts';
import type { RequestEvent } from './model/requests.ts';
import { verifyRequest } from './model/signing.ts';
import { createIdentity, createTest } from './test.setup.ts';

type Test = ReturnType<typeof createTest>;

const SECRET = 'n'.repeat(64);
const WEBHOOK_URL = 'http://n8n:5678/webhook/request-notification';

type Reply = Readonly<{ status: number }> | 'network_error';

type Call = Readonly<{
  url: string;
  method: string | undefined;
  redirect: string | undefined;
  headers: Readonly<Record<string, string>>;
  body: string;
  at: number;
}>;

/**
 * A stand-in for n8n's webhook: answers each call with the next reply (the last one repeats)
 * and records what it received. `beforeReply` runs first, as n8n's claim or complete would.
 */
const stubWebhook = (
  replies: readonly Reply[],
  beforeReply: (call: number) => Promise<void> = () => Promise.resolve(),
) => {
  const calls: Call[] = [];
  const fetchStub = vi.fn(async (url: URL | string, init?: RequestInit) => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    // eslint-disable-next-line functional/immutable-data -- the stub's own call log
    calls.push({
      url: String(url),
      method: init?.method,
      redirect: init?.redirect,
      headers,
      body: typeof init?.body === 'string' ? init.body : '',
      at: Date.now(),
    });
    await beforeReply(calls.length);
    const reply = replies[Math.min(calls.length, replies.length) - 1] ?? 'network_error';
    if (reply === 'network_error') throw new TypeError('fetch failed');
    return new Response('reply body', { status: reply.status });
  });
  vi.stubGlobal('fetch', fetchStub);
  return calls;
};

/** Alice owns a drill; Bob asked to borrow it. Written straight to the database. */
const setup = async () => {
  const t = createTest();
  const { requestId } = await t.run(async (ctx) => {
    const aliceId = await ctx.db.insert('users', {
      tokenIdentifier: 'issuer|alice',
      firstName: 'Alice',
      email: 'alice@example.com',
      role: 'user',
    });
    const bobId = await ctx.db.insert('users', {
      tokenIdentifier: 'issuer|bob',
      firstName: 'Bob',
      email: 'bob@example.com',
      role: 'user',
    });
    const toolId = await ctx.db.insert('tools', {
      ownerId: aliceId,
      name: 'Cordless drill',
      category: 'power_tools',
      condition: 'good',
      description: 'Two batteries included.',
      listing: { status: 'listed' },
      updatedAt: 0,
    });
    const id = await ctx.db.insert('borrowRequests', {
      toolId,
      ownerId: aliceId,
      borrowerId: bobId,
      startDate: '2027-01-10',
      endDate: '2027-01-12',
      note: 'Back by Sunday.',
      state: { status: 'pending' },
    });
    return { requestId: id };
  });
  return { t, requestId };
};

const enqueue = (t: Test, requestId: Id<'borrowRequests'>, event: RequestEvent) =>
  t.run(async (ctx) => {
    await enqueueEvent(ctx, { requestId, event });
  });

const readEvents = (t: Test) =>
  t.run((ctx) => ctx.db.query('automationEvents').collect()) as Promise<
    readonly Doc<'automationEvents'>[]
  >;

const deliveryOf = async (t: Test): Promise<Delivery | undefined> => {
  const [event] = await readEvents(t);
  return event?.delivery;
};

const setDelivery = (t: Test, delivery: Delivery) =>
  t.run(async (ctx) => {
    const [event] = await ctx.db.query('automationEvents').collect();
    if (event !== undefined) await ctx.db.patch('automationEvents', event._id, { delivery });
  });

const runScheduled = (t: Test) => t.finishAllScheduledFunctions(() => vi.runAllTimers());

/** Moves the clock forward and runs whatever came due. */
const advance = async (t: Test, ms: number) => {
  vi.advanceTimersByTime(ms);
  await t.finishInProgressScheduledFunctions();
};

/** Runs the five delivery attempts, which start 0, 1, 6, 21 and 51 minutes after enqueueing. */
const runAllAttempts = async (t: Test) => {
  await advance(t, 1);
  await advance(t, 60_000);
  await advance(t, 5 * 60_000);
  await advance(t, 15 * 60_000);
  await advance(t, 30 * 60_000);
};

/** What a delivery ended as, without its timestamp. */
const outcomeOf = (delivery: Delivery | undefined) => ({
  status: delivery?.status,
  errorCode: delivery?.status === 'failed' ? delivery.errorCode : undefined,
});

/** When the last webhook call happened: Convex records a failure at that instant. */
const lastCallTime = (calls: readonly Call[]) => calls.at(-1)?.at;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2027-01-05T09:00:00Z'));
  vi.stubEnv('N8N_WEBHOOK_SECRET', SECRET);
  vi.stubEnv('N8N_REQUEST_WEBHOOK_URL', WEBHOOK_URL);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('enqueueEvent', () => {
  test('given the same event twice, should keep one outbox row and send once', async () => {
    const calls = stubWebhook([{ status: 200 }]);
    const { t, requestId } = await setup();
    await enqueue(t, requestId, { status: 'approved' });
    await enqueue(t, requestId, { status: 'approved' });
    await runScheduled(t);

    const actual = { rows: (await readEvents(t)).length, calls: calls.length };
    const expected = { rows: 1, calls: 1 };

    expect(actual).toEqual(expected);
  });
});

describe('automation.deliver for lender notices', () => {
  const ownerOf = (t: Test, requestId: Id<'borrowRequests'>) =>
    t.run(async (ctx) => {
      const request = await ctx.db.get('borrowRequests', requestId);
      if (request === null) throw new Error('Seeded request missing');
      return { toolId: request.toolId, ownerId: request.ownerId };
    });

  test('given a removed listing, should send the owner only their name, email and the tool name', async () => {
    const calls = stubWebhook([{ status: 200 }]);
    const { t, requestId } = await setup();
    const { toolId } = await ownerOf(t, requestId);
    await t.run((ctx) =>
      enqueueNotification(ctx, {
        idempotencyKey: 'notify:tool:t1:removed',
        notice: { kind: 'listing_removed', toolId },
      }),
    );
    await advance(t, 1);

    const actual = JSON.parse(calls[0]?.body ?? 'null') as unknown;
    const expected = {
      eventKey: 'notify:tool:t1:removed',
      type: 'listing.removed',
      recipient: { email: 'alice@example.com', firstName: 'Alice' },
      tool: { name: 'Cordless drill' },
    };

    expect(actual).toEqual(expected);
  });

  test.each([
    [true, 'trusted_lender.marked'],
    [false, 'trusted_lender.unmarked'],
  ] as const)('given trusted %s, should send %s with only the recipient', async (trusted, type) => {
    const calls = stubWebhook([{ status: 200 }]);
    const { t, requestId } = await setup();
    const { ownerId } = await ownerOf(t, requestId);
    await t.run((ctx) =>
      enqueueNotification(ctx, {
        idempotencyKey: 'notify:user:u1:x:1',
        notice: { kind: 'trusted_lender_changed', userId: ownerId, trusted },
      }),
    );
    await advance(t, 1);

    const actual = JSON.parse(calls[0]?.body ?? 'null') as unknown;
    const expected = {
      eventKey: 'notify:user:u1:x:1',
      type,
      recipient: { email: 'alice@example.com', firstName: 'Alice' },
    };

    expect(actual).toEqual(expected);
  });
});

describe('automation.deliver', () => {
  test('given a 200, should leave the event for n8n to complete for one lease', async () => {
    const calls = stubWebhook([{ status: 200 }]);
    const { t, requestId } = await setup();
    await enqueue(t, requestId, { status: 'approved' });
    await advance(t, 1);
    await advance(t, LEASE_MS - 1);

    const actual = { calls: calls.length, delivery: await deliveryOf(t) };
    const expected = { calls: 1, delivery: { status: 'queued', attempts: 0 } };

    expect(actual).toEqual(expected);
  });

  test('given a 200 that n8n never completes, should record lease_expired after one lease', async () => {
    const calls = stubWebhook([{ status: 200 }]);
    const { t, requestId } = await setup();
    await enqueue(t, requestId, { status: 'approved' });
    await advance(t, 1);
    await advance(t, LEASE_MS);

    const actual = { calls: calls.length, delivery: await deliveryOf(t) };
    const expected = {
      calls: 1,
      delivery: {
        status: 'failed',
        attempts: 0,
        failedAt: (calls[0]?.at ?? 0) + LEASE_MS,
        errorCode: 'lease_expired',
      },
    };

    expect(actual).toEqual(expected);
  });

  test('given a 200 after n8n completed the event, should leave it delivered', async () => {
    const { t, requestId } = await setup();
    const completed: Delivery = { status: 'delivered', attempts: 1, deliveredAt: Date.now() };
    stubWebhook([{ status: 200 }], () => setDelivery(t, completed));
    await enqueue(t, requestId, { status: 'approved' });
    await runScheduled(t);

    const actual = await deliveryOf(t);
    const expected = completed;

    expect(actual).toEqual(expected);
  });

  test.each([
    [{ status: 'approved' }, 'request.approved', undefined],
    [{ status: 'declined', reason: 'overlap' }, 'request.declined', 'overlap'],
    [{ status: 'cancelled', reason: 'listing_removed' }, 'request.cancelled', 'listing_removed'],
    [{ status: 'returned' }, 'request.returned', undefined],
  ] as const)('given %j, should send it to the borrower only', async (event, type, reason) => {
    const calls = stubWebhook([{ status: 200 }]);
    const { t, requestId } = await setup();
    await enqueue(t, requestId, event);
    await advance(t, 1);

    const actual = JSON.parse(calls[0]?.body ?? 'null') as unknown;
    const expected = {
      eventKey:
        reason === undefined
          ? `notify:${requestId}:${event.status}`
          : `notify:${requestId}:${event.status}:${reason}`,
      type,
      ...(reason === undefined ? {} : { reason }),
      recipient: { email: 'bob@example.com', firstName: 'Bob' },
      tool: { name: 'Cordless drill' },
      dates: { start: '2027-01-10', end: '2027-01-12' },
    };

    expect(actual).toEqual(expected);
  });

  test('given a new request, should POST the minimal payload to the owner, signed for the path', async () => {
    const calls = stubWebhook([{ status: 200 }]);
    const { t, requestId } = await setup();
    await enqueue(t, requestId, { status: 'pending' });
    await advance(t, 1);
    const [call] = calls;

    const actual = {
      url: call?.url,
      method: call?.method,
      redirect: call?.redirect,
      body: JSON.parse(call?.body ?? 'null') as unknown,
    };
    const expected = {
      url: WEBHOOK_URL,
      method: 'POST',
      redirect: 'manual',
      body: {
        eventKey: `notify:${requestId}:pending`,
        type: 'request.created',
        recipient: { email: 'alice@example.com', firstName: 'Alice' },
        tool: { name: 'Cordless drill' },
        dates: { start: '2027-01-10', end: '2027-01-12' },
      },
    };

    expect(actual).toEqual(expected);
  });

  test('given a delivered call, should carry a signature n8n can verify for its path', async () => {
    const calls = stubWebhook([{ status: 200 }]);
    const { t, requestId } = await setup();
    await enqueue(t, requestId, { status: 'declined', reason: 'owner' });
    await advance(t, 1);
    const [call] = calls;

    const actual = await verifyRequest({
      secret: SECRET,
      now: call?.at ?? 0,
      headers: {
        timestamp: call?.headers['x-lendloop-timestamp'] ?? null,
        signature: call?.headers['x-lendloop-signature'] ?? null,
      },
      method: 'POST',
      path: '/webhook/request-notification',
      body: call?.body ?? '',
    });
    const expected = { ok: true };

    expect(actual).toEqual(expected);
  });

  test('given a 503 every time, should try 5 times and then record failed', async () => {
    const calls = stubWebhook([{ status: 503 }]);
    const { t, requestId } = await setup();
    await enqueue(t, requestId, { status: 'approved' });
    await runScheduled(t);

    const actual = { calls: calls.length, delivery: await deliveryOf(t) };
    const expected = {
      calls: 5,
      delivery: {
        status: 'failed',
        attempts: 0,
        failedAt: lastCallTime(calls),
        errorCode: 'http_5xx',
      },
    };

    expect(actual).toEqual(expected);
  });

  test('given the retries, should wait 1, 5, 15 and 30 minutes between attempts', async () => {
    const times: number[] = [];
    stubWebhook([{ status: 503 }], () => {
      // eslint-disable-next-line functional/immutable-data -- the test's own log
      times.push(Date.now());
      return Promise.resolve();
    });
    const { t, requestId } = await setup();
    await enqueue(t, requestId, { status: 'approved' });
    await runScheduled(t);

    const actual = times.slice(1).map((time, index) => (time - (times[index] ?? 0)) / 60_000);
    const expected = [1, 5, 15, 30];

    expect(actual).toEqual(expected);
  });

  test('given a 429 then a 200, should retry and stop once n8n accepts', async () => {
    const calls = stubWebhook([{ status: 429 }, { status: 200 }]);
    const { t, requestId } = await setup();
    await enqueue(t, requestId, { status: 'approved' });
    await advance(t, 1);
    await advance(t, 60_000);
    await advance(t, LEASE_MS - 1);

    const actual = { calls: calls.length, ...outcomeOf(await deliveryOf(t)) };
    const expected = { calls: 2, status: 'queued', errorCode: undefined };

    expect(actual).toEqual(expected);
  });

  test('given network errors every time, should record failed with network_error', async () => {
    const calls = stubWebhook(['network_error']);
    const { t, requestId } = await setup();
    await enqueue(t, requestId, { status: 'approved' });
    await runScheduled(t);

    const actual = { calls: calls.length, delivery: await deliveryOf(t) };
    const expected = {
      calls: 5,
      delivery: {
        status: 'failed',
        attempts: 0,
        failedAt: lastCallTime(calls),
        errorCode: 'network_error',
      },
    };

    expect(actual).toEqual(expected);
  });

  test('given a 401, should record failed after one attempt', async () => {
    const calls = stubWebhook([{ status: 401 }]);
    const { t, requestId } = await setup();
    await enqueue(t, requestId, { status: 'approved' });
    await runScheduled(t);

    const actual = { calls: calls.length, ...outcomeOf(await deliveryOf(t)) };
    const expected = { calls: 1, status: 'failed', errorCode: 'http_4xx' };

    expect(actual).toEqual(expected);
  });

  test('given a redirect, should not follow it and record failed', async () => {
    const calls = stubWebhook([{ status: 302 }]);
    const { t, requestId } = await setup();
    await enqueue(t, requestId, { status: 'approved' });
    await runScheduled(t);

    const actual = { calls: calls.length, ...outcomeOf(await deliveryOf(t)) };
    const expected = { calls: 1, status: 'failed', errorCode: 'http_unexpected' };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['N8N_WEBHOOK_SECRET', ''],
    ['N8N_WEBHOOK_SECRET', 'too-short'],
    ['N8N_REQUEST_WEBHOOK_URL', ''],
    ['N8N_REQUEST_WEBHOOK_URL', 'http://n8n.example.com/webhook/request-notification'],
  ])(
    'given %s set to %j, should fail closed with config_missing and send nothing',
    async (name, value) => {
      vi.stubEnv(name, value);
      const calls = stubWebhook([{ status: 200 }]);
      const { t, requestId } = await setup();
      await enqueue(t, requestId, { status: 'approved' });
      await runScheduled(t);

      const actual = { calls: calls.length, ...outcomeOf(await deliveryOf(t)) };
      const expected = { calls: 0, status: 'failed', errorCode: 'config_missing' };

      expect(actual).toEqual(expected);
    },
  );

  test('given n8n completed the event before the last attempt failed, should leave it delivered', async () => {
    const { t, requestId } = await setup();
    const completed: Delivery = { status: 'delivered', attempts: 1, deliveredAt: Date.now() };
    stubWebhook([{ status: 503 }], async (call) => {
      // n8n sends and completes during the fifth call, but its reply is lost.
      if (call === 5) await setDelivery(t, completed);
    });
    await enqueue(t, requestId, { status: 'approved' });
    await runScheduled(t);

    const actual = await deliveryOf(t);
    const expected = completed;

    expect(actual).toEqual(expected);
  });

  test('given a live lease on the last failure, should keep it claimed until the lease ends', async () => {
    const { t, requestId } = await setup();
    const claimedAt = { value: 0 };
    stubWebhook([{ status: 503 }], async (call) => {
      if (call !== 5) return;
      // eslint-disable-next-line functional/immutable-data -- records when n8n claimed it
      claimedAt.value = Date.now();
      await setDelivery(t, { status: 'claimed', attempts: 1, leaseUntil: Date.now() + LEASE_MS });
    });
    await enqueue(t, requestId, { status: 'approved' });
    await runAllAttempts(t);
    await advance(t, LEASE_MS - 1);
    const beforeLeaseEnds = await deliveryOf(t);
    await advance(t, 1);

    const actual = { beforeLeaseEnds, afterLeaseEnds: await deliveryOf(t) };
    const expected = {
      beforeLeaseEnds: { status: 'claimed', attempts: 1, leaseUntil: claimedAt.value + LEASE_MS },
      afterLeaseEnds: {
        status: 'failed',
        attempts: 1,
        failedAt: claimedAt.value + LEASE_MS,
        errorCode: 'lease_expired',
      },
    };

    expect(actual).toEqual(expected);
  });

  test('given n8n completes during the lease, should leave the event delivered', async () => {
    const { t, requestId } = await setup();
    stubWebhook([{ status: 503 }], async (call) => {
      if (call === 5) {
        await setDelivery(t, { status: 'claimed', attempts: 1, leaseUntil: Date.now() + LEASE_MS });
      }
    });
    await enqueue(t, requestId, { status: 'approved' });
    await runAllAttempts(t);
    const completed: Delivery = { status: 'delivered', attempts: 1, deliveredAt: Date.now() };
    await setDelivery(t, completed);
    await runScheduled(t);

    const actual = await deliveryOf(t);
    const expected = completed;

    expect(actual).toEqual(expected);
  });

  test('given an event that already failed, should not send it again', async () => {
    const calls = stubWebhook([{ status: 200 }]);
    const { t, requestId } = await setup();
    await enqueue(t, requestId, { status: 'approved' });
    await setDelivery(t, { status: 'failed', attempts: 0, failedAt: 1, errorCode: 'http_4xx' });
    await runScheduled(t);

    const actual = calls.length;
    const expected = 0;

    expect(actual).toEqual(expected);
  });
});

describe('admin actions on a lender', () => {
  test('given an admin who removes a listing and marks then unmarks its owner, should email the owner each time', async () => {
    const calls = stubWebhook([{ status: 200 }]);
    const t = createTest();
    const alice = t.withIdentity(createIdentity());
    const ada = t.withIdentity(
      createIdentity({ subject: 'user_ada', givenName: 'Ada', email: 'ada@example.com' }),
    );
    const aliceId = await alice.mutation(api.users.ensureCurrent, {});
    await ada.mutation(api.users.ensureCurrent, {});
    await t.mutation(internal.admin.setRole, { email: 'ada@example.com', role: 'admin' });
    const toolId = await alice.mutation(api.tools.create, {
      name: 'Cordless drill',
      category: 'power_tools',
      condition: 'good',
      description: 'Two batteries included.',
    });
    await ada.mutation(api.admin.removeTool, { toolId });
    await advance(t, 1);
    await ada.mutation(api.admin.setTrustedLender, { userId: aliceId, trusted: true });
    await advance(t, 1);
    await ada.mutation(api.admin.setTrustedLender, { userId: aliceId, trusted: false });
    await advance(t, 1);

    const actual = calls.map(({ body }) => {
      const { type, recipient, tool } = JSON.parse(body) as Readonly<Record<string, unknown>>;
      return { type, recipient, ...(tool === undefined ? {} : { tool }) };
    });
    const recipient = { email: 'alice@example.com', firstName: 'Alice' };
    const expected = [
      { type: 'listing.removed', recipient, tool: { name: 'Cordless drill' } },
      { type: 'trusted_lender.marked', recipient },
      { type: 'trusted_lender.unmarked', recipient },
    ];

    expect(actual).toEqual(expected);
  });
});

describe('request mutations', () => {
  test('given a request that is then approved, should deliver one notification for each', async () => {
    const calls = stubWebhook([{ status: 200 }]);
    const t = createTest();
    const alice = t.withIdentity(createIdentity());
    const bob = t.withIdentity(
      createIdentity({ subject: 'user_bob', givenName: 'Bob', email: 'bob@example.com' }),
    );
    await alice.mutation(api.users.ensureCurrent, {});
    await bob.mutation(api.users.ensureCurrent, {});
    const toolId = await alice.mutation(api.tools.create, {
      name: 'Cordless drill',
      category: 'power_tools',
      condition: 'good',
      description: 'Two batteries included.',
    });
    const requestId = await bob.mutation(api.requests.create, {
      toolId,
      startDate: '2027-01-10',
      endDate: '2027-01-12',
    });
    await advance(t, 1);
    await alice.mutation(api.requests.approve, { requestId });
    await advance(t, 1);

    const actual = calls.map(({ body }) => {
      const { type, recipient } = JSON.parse(body) as Readonly<{
        type: string;
        recipient: Readonly<{ email: string }>;
      }>;
      return { type, to: recipient.email };
    });
    const expected = [
      { type: 'request.created', to: 'alice@example.com' },
      { type: 'request.approved', to: 'bob@example.com' },
    ];

    expect(actual).toEqual(expected);
  });
});
