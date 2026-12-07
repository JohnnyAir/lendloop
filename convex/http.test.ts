// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { LEASE_MS, type Delivery } from './model/delivery.ts';
import { addDays, toLocalDate, type IsoDate } from './model/time.ts';
import { signRequest } from './model/signing.ts';
import { MAX_BODY_BYTES } from './model/webhooks.ts';
import { createTest } from './test.setup.ts';

type Test = ReturnType<typeof createTest>;

const SECRET = 'c'.repeat(64);
const OTHER_SECRET = 'd'.repeat(64);

const CLAIM = '/n8n/deliveries/claim';
const COMPLETE = '/n8n/deliveries/complete';
const OVERDUE = '/n8n/overdue-loans';
const FAILURES = '/n8n/workflow-failures';

/** Today in the neighbourhood, because the endpoints read the real clock. */
const today = toLocalDate(Date.now());
const day = (offset: number): IsoDate => addDays(today, offset);

type SendOptions = Readonly<{
  secret?: string;
  now?: number;
  signedPath?: string;
  signedMethod?: string;
  query?: string;
  headers?: Readonly<Record<string, string>>;
  rawBody?: string;
  signedBody?: string;
  unsigned?: boolean;
}>;

/** POSTs `body` to an endpoint, signed the way n8n signs it unless an option changes that. */
const send = async (
  t: Test,
  path: string,
  body: unknown,
  {
    secret = SECRET,
    now = Date.now(),
    signedPath = path,
    signedMethod = 'POST',
    query = '',
    headers = {},
    rawBody = JSON.stringify(body),
    signedBody = rawBody,
    unsigned = false,
  }: SendOptions = {},
) => {
  const signature = await signRequest({
    secret,
    now,
    method: signedMethod,
    path: signedPath,
    body: signedBody,
  });
  const response = await t.fetch(`${path}${query}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(unsigned
        ? {}
        : {
            'X-LendLoop-Timestamp': signature.timestamp,
            'X-LendLoop-Signature': signature.signature,
          }),
      ...headers,
    },
    body: rawBody,
  });
  return { status: response.status, body: (await response.json()) as unknown };
};

type OverduePage = Readonly<{
  loans: readonly Readonly<{ requestId: string }>[];
  nextCursor: string | null;
}>;

type Seeded = Readonly<{
  t: Test;
  toolId: Id<'tools'>;
  aliceId: Id<'users'>;
  bobId: Id<'users'>;
}>;

/** Alice lends a drill to Bob; no requests yet. Written straight to the database. */
const setup = async (): Promise<Seeded> => {
  const t = createTest();
  const ids = await t.run(async (ctx) => {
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
    return { aliceId, bobId, toolId };
  });
  return { t, ...ids };
};

const insertLoan = (
  { t, toolId, aliceId, bobId }: Seeded,
  {
    from,
    to,
    state = { status: 'approved', approvedAt: 1 },
  }: Readonly<{ from: number; to: number; state?: Doc<'borrowRequests'>['state'] }>,
) =>
  t.run((ctx) =>
    ctx.db.insert('borrowRequests', {
      toolId,
      ownerId: aliceId,
      borrowerId: bobId,
      startDate: day(from),
      endDate: day(to),
      note: 'Back by Sunday.',
      state,
    }),
  );

const insertEvent = (
  seeded: Seeded,
  { key = 'notify:x:approved', delivery }: Readonly<{ key?: string; delivery: Delivery }>,
) =>
  seeded.t.run(async (ctx) => {
    const requestId = await ctx.db.insert('borrowRequests', {
      toolId: seeded.toolId,
      ownerId: seeded.aliceId,
      borrowerId: seeded.bobId,
      startDate: day(1),
      endDate: day(2),
      state: { status: 'approved', approvedAt: 1 },
    });
    return ctx.db.insert('automationEvents', {
      requestId,
      idempotencyKey: key,
      notice: { kind: 'request_notification', event: { status: 'approved' } },
      delivery,
    });
  });

const readEvents = (t: Test) =>
  t.run((ctx) => ctx.db.query('automationEvents').collect()) as Promise<
    readonly Doc<'automationEvents'>[]
  >;

const readFailures = (t: Test) =>
  t.run((ctx) => ctx.db.query('workflowFailures').collect()) as Promise<
    readonly Doc<'workflowFailures'>[]
  >;

const NOTIFICATION_CLAIM = { kind: 'request_notification', eventKey: 'notify:x:approved' };
const FAILURE = {
  executionId: 'exec_123',
  workflowName: 'request-notification',
  failedNode: 'Send email',
  errorCode: 'SMTP_FAILED',
};

const VALID_BODIES = [
  [CLAIM, NOTIFICATION_CLAIM],
  [COMPLETE, { eventKey: 'notify:x:approved' }],
  [OVERDUE, { cursor: null }],
  [FAILURES, FAILURE],
] as const;

beforeEach(() => {
  vi.stubEnv('CONVEX_WEBHOOK_SECRET', SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('signature checks on every endpoint', () => {
  const UNAUTHORIZED = { status: 401, body: { error: 'unauthorized' } };

  test.each(
    VALID_BODIES.flatMap(([path, body]) =>
      [
        ['no signature headers', { unsigned: true }],
        ['a wrong secret', { secret: OTHER_SECRET }],
        ['a timestamp 6 minutes old', { now: Date.now() - 6 * 60_000 }],
        ['a timestamp 6 minutes ahead', { now: Date.now() + 6 * 60_000 }],
        ['a signature for another endpoint', { signedPath: path === CLAIM ? COMPLETE : CLAIM }],
        ['a signature for another method', { signedMethod: 'PUT' }],
        ['a non-integer timestamp', { headers: { 'X-LendLoop-Timestamp': '1.5' } }],
        ['a malformed signature', { headers: { 'X-LendLoop-Signature': 'v1=zz' } }],
      ].map(([label, options]) => [path, label, body, options] as const),
    ),
  )('given %s with %s, should answer 401', async (path, _label, body, options) => {
    const { t } = await setup();

    const actual = await send(t, path, body, options as SendOptions);
    const expected = UNAUTHORIZED;

    expect(actual).toEqual(expected);
  });

  test.each(VALID_BODIES.map(([path]) => path))(
    'given %s with a forged non-JSON body, should answer 401 without parsing it',
    async (path) => {
      const { t } = await setup();

      const actual = await send(t, path, null, { rawBody: '{not json', unsigned: true });
      const expected = UNAUTHORIZED;

      expect(actual).toEqual(expected);
    },
  );

  test.each(VALID_BODIES.map(([path]) => path))(
    'given %s with a signed non-JSON body, should answer 400',
    async (path) => {
      const { t } = await setup();

      const actual = await send(t, path, null, { rawBody: '{not json' });
      const expected = { status: 400, body: { error: 'invalid_request' } };

      expect(actual).toEqual(expected);
    },
  );

  test.each(VALID_BODIES)(
    'given %s with a query string, should answer 400 even when signed',
    async (path, body) => {
      const { t } = await setup();

      const actual = await send(t, path, body, { query: '?cursor=x' });
      const expected = { status: 400, body: { error: 'invalid_request' } };

      expect(actual).toEqual(expected);
    },
  );

  test('given a body changed after signing, should answer 401', async () => {
    const { t } = await setup();

    const actual = await send(t, OVERDUE, null, {
      signedBody: '{"cursor":null}',
      rawBody: '{"cursor":"x"}',
    });
    const expected = UNAUTHORIZED;

    expect(actual).toEqual(expected);
  });

  test('given a signed body with unusual whitespace, should verify the exact bytes and accept it', async () => {
    const { t } = await setup();

    const actual = await send(t, OVERDUE, null, { rawBody: '{ "cursor" :  null }' });
    const expected = { status: 200, body: { asOf: today, loans: [], nextCursor: null } };

    expect(actual).toEqual(expected);
  });

  test('given an empty query string, should answer 400', async () => {
    const { t } = await setup();

    const actual = await send(t, OVERDUE, { cursor: null }, { query: '?' });
    const expected = { status: 400, body: { error: 'invalid_request' } };

    expect(actual).toEqual(expected);
  });

  test('given a streamed body over the size limit with no length, should answer 413', async () => {
    const { t } = await setup();
    const chunk = new TextEncoder().encode('x'.repeat(4096));
    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => {
        Array.from({ length: 5 }).forEach(() => {
          controller.enqueue(chunk);
        });
        controller.close();
      },
    });

    const response = await t.fetch(OVERDUE, {
      method: 'POST',
      body: stream,
      duplex: 'half',
    } as RequestInit);
    const actual = { status: response.status, body: (await response.json()) as unknown };
    const expected = { status: 413, body: { error: 'too_large' } };

    expect(actual).toEqual(expected);
  });

  test('given a signed but invalid cursor, should answer a generic 500', async () => {
    const { t } = await setup();

    const actual = await send(t, OVERDUE, { cursor: 'not-a-cursor' });
    const expected = { status: 500, body: { error: 'server_error' } };

    expect(actual).toEqual(expected);
  });

  test('given a body over the size limit, should answer 413', async () => {
    const { t } = await setup();
    const body = { cursor: 'x'.repeat(MAX_BODY_BYTES) };

    const actual = await send(t, OVERDUE, body);
    const expected = { status: 413, body: { error: 'too_large' } };

    expect(actual).toEqual(expected);
  });

  test('given no CONVEX_WEBHOOK_SECRET, should fail closed with 500', async () => {
    vi.stubEnv('CONVEX_WEBHOOK_SECRET', '');
    const { t } = await setup();

    const actual = await send(t, OVERDUE, { cursor: null });
    const expected = { status: 500, body: { error: 'server_error' } };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['an unknown key', { cursor: null, extra: 1 }],
    ['a missing key', {}],
    ['a cursor of the wrong type', { cursor: 5 }],
  ])('given a signed body with %s, should answer 400', async (_label, body) => {
    const { t } = await setup();

    const actual = await send(t, OVERDUE, body);
    const expected = { status: 400, body: { error: 'invalid_request' } };

    expect(actual).toEqual(expected);
  });
});

describe('rate limits', () => {
  const sendMany = (count: number, call: () => Promise<{ status: number }>) =>
    Array.from({ length: count }).reduce<Promise<readonly number[]>>(
      async (previous) => [...(await previous), (await call()).status],
      Promise.resolve([]),
    );

  test('given 61 signed calls in a minute, should refuse the 61st with 429', async () => {
    const { t } = await setup();

    const statuses = await sendMany(61, () => send(t, OVERDUE, { cursor: null }));
    const actual = { ok: statuses.filter((s) => s === 200).length, last: statuses.at(-1) };
    const expected = { ok: 60, last: 429 };

    expect(actual).toEqual(expected);
  });

  test('given a used-up overdue bucket, should still answer claims from their own bucket', async () => {
    const { t } = await setup();
    await sendMany(61, () => send(t, OVERDUE, { cursor: null }));

    const actual = (await send(t, CLAIM, NOTIFICATION_CLAIM)).status;
    const expected = 404;

    expect(actual).toEqual(expected);
  });

  test('given 61 failure reports in a minute, should refuse the 61st with 429', async () => {
    const { t } = await setup();

    const statuses = await sendMany(61, () => send(t, FAILURES, FAILURE));
    const actual = statuses.at(-1);
    const expected = 429;

    expect(actual).toEqual(expected);
  });

  test('given 100 forged calls first, should still accept 60 signed calls', async () => {
    const { t } = await setup();
    await sendMany(100, () => send(t, OVERDUE, { cursor: null }, { secret: OTHER_SECRET }));

    const statuses = await sendMany(60, () => send(t, OVERDUE, { cursor: null }));
    const actual = statuses.filter((s) => s === 200).length;
    const expected = 60;

    expect(actual).toEqual(expected);
  });
});

describe('POST /n8n/deliveries/claim for a request notification', () => {
  const NOW = Date.now();

  test.each([
    ['a queued event', { status: 'queued', attempts: 0 }, 'proceed'],
    ['an expired claim', { status: 'claimed', attempts: 1, leaseUntil: NOW - 1 }, 'proceed'],
    ['a live claim', { status: 'claimed', attempts: 1, leaseUntil: NOW + LEASE_MS }, 'busy'],
    ['a delivered event', { status: 'delivered', attempts: 1, deliveredAt: NOW }, 'skip'],
    [
      'a failed event',
      { status: 'failed', attempts: 0, failedAt: NOW, errorCode: 'http_4xx' },
      'skip',
    ],
  ] as const)('given %s, should answer %s', async (_label, delivery, decision) => {
    const seeded = await setup();
    await insertEvent(seeded, { delivery });

    const actual = await send(seeded.t, CLAIM, NOTIFICATION_CLAIM);
    const expected = { status: 200, body: { decision, eventKey: 'notify:x:approved' } };

    expect(actual).toEqual(expected);
  });

  test('given a queued event claimed twice, should answer proceed then busy', async () => {
    const seeded = await setup();
    await insertEvent(seeded, { delivery: { status: 'queued', attempts: 0 } });

    const first = await send(seeded.t, CLAIM, NOTIFICATION_CLAIM);
    const second = await send(seeded.t, CLAIM, NOTIFICATION_CLAIM);
    const actual = [first.body, second.body];
    const expected = [
      { decision: 'proceed', eventKey: 'notify:x:approved' },
      { decision: 'busy', eventKey: 'notify:x:approved' },
    ];

    expect(actual).toEqual(expected);
  });

  test('given a claim n8n never completes, should return the event to the queue when the lease ends', async () => {
    vi.useFakeTimers({ now: Date.now() });
    const seeded = await setup();
    await insertEvent(seeded, { delivery: { status: 'queued', attempts: 0 } });
    await send(seeded.t, CLAIM, NOTIFICATION_CLAIM);

    vi.advanceTimersByTime(LEASE_MS + 1);
    await seeded.t.finishInProgressScheduledFunctions();
    const [released] = await readEvents(seeded.t);
    const retry = await send(seeded.t, CLAIM, NOTIFICATION_CLAIM);
    const actual = { delivery: released?.delivery, retry: retry.body };
    const expected = {
      delivery: { status: 'queued', attempts: 1 },
      retry: { decision: 'proceed', eventKey: 'notify:x:approved' },
    };

    expect(actual).toEqual(expected);
  });

  test('given a lender notice claim n8n never completes, should return it to the queue when the lease ends', async () => {
    vi.useFakeTimers({ now: Date.now() });
    const seeded = await setup();
    const eventKey = 'notify:tool:t1:removed';
    await seeded.t.run((ctx) =>
      ctx.db.insert('automationEvents', {
        idempotencyKey: eventKey,
        notice: { kind: 'listing_removed', toolId: seeded.toolId },
        delivery: { status: 'queued', attempts: 0 },
      }),
    );
    await send(seeded.t, CLAIM, { kind: 'request_notification', eventKey });

    vi.advanceTimersByTime(LEASE_MS + 1);
    await seeded.t.finishInProgressScheduledFunctions();
    const actual = (await readEvents(seeded.t))[0]?.delivery;
    const expected = { status: 'queued', attempts: 1 };

    expect(actual).toEqual(expected);
  });

  test('given a completion that arrives after the claim was released, should still mark it delivered', async () => {
    vi.useFakeTimers({ now: Date.now() });
    const seeded = await setup();
    await insertEvent(seeded, { delivery: { status: 'queued', attempts: 0 } });
    await send(seeded.t, CLAIM, NOTIFICATION_CLAIM);
    vi.advanceTimersByTime(LEASE_MS + 1);
    await seeded.t.finishInProgressScheduledFunctions();

    const completed = await send(seeded.t, COMPLETE, { eventKey: 'notify:x:approved' });
    const retry = await send(seeded.t, CLAIM, NOTIFICATION_CLAIM);
    const [event] = await readEvents(seeded.t);
    const actual = {
      completed: completed.status,
      retry: retry.body,
      status: event?.delivery.status,
    };
    const expected = {
      completed: 200,
      retry: { decision: 'skip', eventKey: 'notify:x:approved' },
      status: 'delivered',
    };

    expect(actual).toEqual(expected);
  });

  test('given the last attempt gave up during a live claim, should end failed when the lease ends', async () => {
    vi.useFakeTimers({ now: Date.now() });
    const seeded = await setup();
    const eventId = await insertEvent(seeded, { delivery: { status: 'queued', attempts: 0 } });
    await send(seeded.t, CLAIM, NOTIFICATION_CLAIM);
    await seeded.t.mutation(internal.automation.recordFailure, {
      eventId,
      errorCode: 'network_error',
    });

    vi.advanceTimersByTime(LEASE_MS + 1);
    await seeded.t.finishInProgressScheduledFunctions();
    const [event] = await readEvents(seeded.t);
    const actual = {
      status: event?.delivery.status,
      errorCode: event?.delivery.status === 'failed' ? event.delivery.errorCode : undefined,
    };
    const expected = { status: 'failed', errorCode: 'lease_expired' };

    expect(actual).toEqual(expected);
  });

  test('given an expired overdue reminder claim, should not release it to the queue', async () => {
    const seeded = await setup();
    const loanId = await insertLoan(seeded, { from: -5, to: -2 });
    const expired = { status: 'claimed', attempts: 1, leaseUntil: Date.now() - 1 } as const;
    const eventId = await seeded.t.run((ctx) =>
      ctx.db.insert('automationEvents', {
        requestId: loanId,
        idempotencyKey: `reminder:${loanId}:${today}`,
        notice: { kind: 'overdue_reminder', date: today },
        delivery: expired,
      }),
    );

    await seeded.t.mutation(internal.automation.releaseExpiredClaim, { eventId });
    const [event] = await readEvents(seeded.t);
    const actual = event?.delivery;
    const expected = expired;

    expect(actual).toEqual(expected);
  });

  test('given a lender notice with no request, should claim and complete it by its key', async () => {
    const seeded = await setup();
    const eventKey = 'notify:tool:t1:removed';
    await seeded.t.run((ctx) =>
      ctx.db.insert('automationEvents', {
        idempotencyKey: eventKey,
        notice: { kind: 'listing_removed', toolId: seeded.toolId },
        delivery: { status: 'queued', attempts: 0 },
      }),
    );

    const claimed = await send(seeded.t, CLAIM, { kind: 'request_notification', eventKey });
    const completed = await send(seeded.t, COMPLETE, { eventKey });
    const actual = {
      claim: claimed.body,
      complete: completed.status,
      delivery: (await readEvents(seeded.t))[0]?.delivery.status,
    };
    const expected = {
      claim: { decision: 'proceed', eventKey },
      complete: 200,
      delivery: 'delivered',
    };

    expect(actual).toEqual(expected);
  });

  test('given an unknown event key, should answer 404', async () => {
    const { t } = await setup();

    const actual = await send(t, CLAIM, NOTIFICATION_CLAIM);
    const expected = { status: 404, body: { error: 'not_found' } };

    expect(actual).toEqual(expected);
  });
});

describe('POST /n8n/deliveries/complete', () => {
  const NOW = Date.now();
  const COMPLETION = { eventKey: 'notify:x:approved' };

  test.each([
    ['a live claim', { status: 'claimed', attempts: 1, leaseUntil: NOW + LEASE_MS }],
    ['an expired claim', { status: 'claimed', attempts: 1, leaseUntil: NOW - 1 }],
    [
      'a failed event n8n had claimed',
      { status: 'failed', attempts: 1, failedAt: NOW, errorCode: 'lease_expired' },
    ],
  ] as const)('given %s, should mark it delivered', async (_label, delivery) => {
    const seeded = await setup();
    await insertEvent(seeded, { delivery });

    const response = await send(seeded.t, COMPLETE, COMPLETION);
    const [event] = await readEvents(seeded.t);
    const actual = { status: response.status, delivery: event?.delivery.status };
    const expected = { status: 200, delivery: 'delivered' };

    expect(actual).toEqual(expected);
  });

  test('given an event already delivered, should answer the stored record and change nothing', async () => {
    const seeded = await setup();
    const delivery: Delivery = { status: 'delivered', attempts: 1, deliveredAt: 1_000 };
    await insertEvent(seeded, { delivery });

    const response = await send(seeded.t, COMPLETE, COMPLETION);
    const events = await readEvents(seeded.t);
    const actual = { response, deliveries: events.map((event) => event.delivery) };
    const expected = {
      response: {
        status: 200,
        body: { eventKey: 'notify:x:approved', status: 'delivered', deliveredAt: 1_000 },
      },
      deliveries: [delivery],
    };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['a queued event', { status: 'queued', attempts: 0 }],
    [
      'a failed event no run claimed',
      { status: 'failed', attempts: 0, failedAt: NOW, errorCode: 'config_missing' },
    ],
  ] as const)('given %s, should answer 409 and change nothing', async (_label, delivery) => {
    const seeded = await setup();
    await insertEvent(seeded, { delivery });

    const response = await send(seeded.t, COMPLETE, COMPLETION);
    const [event] = await readEvents(seeded.t);
    const actual = { response, delivery: event?.delivery };
    const expected = { response: { status: 409, body: { error: 'conflict' } }, delivery };

    expect(actual).toEqual(expected);
  });

  test('given an unknown event key, should answer 404', async () => {
    const { t } = await setup();

    const actual = await send(t, COMPLETE, COMPLETION);
    const expected = { status: 404, body: { error: 'not_found' } };

    expect(actual).toEqual(expected);
  });
});

describe('overdue reminders', () => {
  const reminderClaim = (requestId: string) => ({ kind: 'overdue_reminder', requestId });

  test('given an overdue loan, should claim, complete and then skip a second run that day', async () => {
    const seeded = await setup();
    const loanId = await insertLoan(seeded, { from: -5, to: -2 });
    const eventKey = `reminder:${loanId}:${today}`;

    const first = await send(seeded.t, CLAIM, reminderClaim(loanId));
    const during = await send(seeded.t, CLAIM, reminderClaim(loanId));
    const completed = await send(seeded.t, COMPLETE, { eventKey });
    const second = await send(seeded.t, CLAIM, reminderClaim(loanId));
    const list = await send(seeded.t, OVERDUE, { cursor: null });
    const actual = {
      decisions: [first.body, during.body, second.body],
      completed: completed.status,
      rows: (await readEvents(seeded.t)).length,
      listed: list.body,
    };
    const expected = {
      decisions: [
        { decision: 'proceed', eventKey },
        { decision: 'busy', eventKey },
        { decision: 'skip', eventKey },
      ],
      completed: 200,
      rows: 1,
      listed: { asOf: today, loans: [], nextCursor: null },
    };

    expect(actual).toEqual(expected);
  });

  test('given a claimed reminder that is never completed, should mark it failed when the lease ends and let a same-day re-run claim it', async () => {
    vi.useFakeTimers({ now: Date.now() });
    const seeded = await setup();
    const loanId = await insertLoan(seeded, { from: -5, to: -2 });
    const eventKey = `reminder:${loanId}:${today}`;
    await send(seeded.t, CLAIM, reminderClaim(loanId));

    vi.advanceTimersByTime(LEASE_MS + 1);
    await seeded.t.finishInProgressScheduledFunctions();
    const [expired] = await readEvents(seeded.t);
    const listed = (await send(seeded.t, OVERDUE, { cursor: null })).body as OverduePage;
    const rerun = await send(seeded.t, CLAIM, reminderClaim(loanId));
    const actual = {
      expired: {
        status: expired?.delivery.status,
        errorCode: expired?.delivery.status === 'failed' ? expired.delivery.errorCode : undefined,
      },
      listed: listed.loans.map(({ requestId }) => requestId),
      rerun: rerun.body,
    };
    const expected = {
      expired: { status: 'failed', errorCode: 'lease_expired' },
      listed: [loanId],
      rerun: { decision: 'proceed', eventKey },
    };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['a loan due today', { from: -3, to: 0 }],
    ['a loan due tomorrow', { from: -3, to: 1 }],
    [
      'a returned loan',
      { from: -5, to: -2, state: { status: 'returned', approvedAt: 1, returnedAt: 2 } },
    ],
  ] as const)('given %s, should skip it and create no row', async (_label, loan) => {
    const seeded = await setup();
    const loanId = await insertLoan(seeded, loan);

    const response = await send(seeded.t, CLAIM, reminderClaim(loanId));
    const actual = { response, rows: (await readEvents(seeded.t)).length };
    const expected = {
      response: {
        status: 200,
        body: { decision: 'skip', eventKey: `reminder:${loanId}:${today}` },
      },
      rows: 0,
    };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['a malformed id', 'not-an-id'],
    ['an id from another table', 'users'],
  ])('given %s, should answer 404', async (label, requestId) => {
    const seeded = await setup();
    const id = label === 'an id from another table' ? seeded.aliceId : requestId;

    const actual = await send(seeded.t, CLAIM, reminderClaim(id));
    const expected = { status: 404, body: { error: 'not_found' } };

    expect(actual).toEqual(expected);
  });
});

describe('POST /n8n/overdue-loans', () => {
  test('given loans due before, on and after today, should list only the overdue one with exactly the documented fields', async () => {
    const seeded = await setup();
    const overdueId = await insertLoan(seeded, { from: -6, to: -3 });
    await insertLoan(seeded, { from: -2, to: 0 });
    await insertLoan(seeded, { from: 1, to: 2 });
    await insertLoan(seeded, { from: -9, to: -8, state: { status: 'pending' } });

    const actual = await send(seeded.t, OVERDUE, { cursor: null });
    const expected = {
      status: 200,
      body: {
        asOf: today,
        loans: [
          {
            requestId: overdueId,
            borrower: { email: 'bob@example.com', firstName: 'Bob' },
            toolName: 'Cordless drill',
            dueDate: day(-3),
            daysOverdue: 3,
          },
        ],
        nextCursor: null,
      },
    };

    expect(actual).toStrictEqual(expected);
  });

  test('given 101 overdue loans, should return two pages with every loan once, by due date', async () => {
    const seeded = await setup();
    const loanIds = await Promise.all(
      Array.from({ length: 101 }, (_, index) =>
        insertLoan(seeded, { from: -200 + index, to: -110 + index }),
      ),
    );

    const first = (await send(seeded.t, OVERDUE, { cursor: null })).body as OverduePage;
    const second = (await send(seeded.t, OVERDUE, { cursor: first.nextCursor }))
      .body as OverduePage;
    const listed = [...first.loans, ...second.loans];
    const actual = {
      sizes: [first.loans.length, second.loans.length],
      ids: listed.map(({ requestId }) => requestId),
      lastCursor: second.nextCursor,
    };
    const expected = { sizes: [100, 1], ids: loanIds, lastCursor: null };

    expect(actual).toEqual(expected);
  });
});

describe('POST /n8n/overdue-loans with reminders already sent', () => {
  test('given a first page whose reminders were all delivered, should return it empty with a cursor to the rest', async () => {
    const seeded = await setup();
    const loanIds = await Promise.all(
      Array.from({ length: 101 }, (_, index) =>
        insertLoan(seeded, { from: -200 + index, to: -110 + index }),
      ),
    );
    await seeded.t.run(async (ctx) => {
      await Promise.all(
        loanIds.slice(0, 100).map((requestId) =>
          ctx.db.insert('automationEvents', {
            requestId,
            idempotencyKey: `reminder:${requestId}:${today}`,
            notice: { kind: 'overdue_reminder', date: today },
            delivery: { status: 'delivered', attempts: 1, deliveredAt: 1 },
          }),
        ),
      );
    });

    const first = (await send(seeded.t, OVERDUE, { cursor: null })).body as OverduePage;
    const second = (await send(seeded.t, OVERDUE, { cursor: first.nextCursor }))
      .body as OverduePage;
    const actual = {
      first: first.loans.length,
      hasCursor: first.nextCursor !== null,
      second: second.loans.map(({ requestId }) => requestId),
    };
    const expected = { first: 0, hasCursor: true, second: [loanIds[100]] };

    expect(actual).toEqual(expected);
  });
});

describe('POST /n8n/workflow-failures', () => {
  test('given a failure reported twice, should keep one record', async () => {
    const { t } = await setup();

    const first = await send(t, FAILURES, FAILURE);
    const second = await send(t, FAILURES, FAILURE);
    const records = await readFailures(t);
    const actual = {
      responses: [first, second],
      records: records.map(({ executionId, workflowName, failedNode, errorCode }) => ({
        executionId,
        workflowName,
        failedNode,
        errorCode,
      })),
    };
    const expected = {
      responses: [
        { status: 200, body: { executionId: 'exec_123', status: 'recorded' } },
        { status: 200, body: { executionId: 'exec_123', status: 'recorded' } },
      ],
      records: [FAILURE],
    };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['workflow name', { workflowName: 'overdue-reminders' }],
    ['failed node', { failedNode: 'Claim' }],
    ['error code', { errorCode: 'UNKNOWN' }],
  ])(
    'given a reused execution id with another %s, should answer 409 and keep the first record',
    async (_label, change) => {
      const { t } = await setup();
      await send(t, FAILURES, FAILURE);
      const before = await readFailures(t);

      const response = await send(t, FAILURES, { ...FAILURE, ...change });
      const actual = { response, records: await readFailures(t) };
      const expected = { response: { status: 409, body: { error: 'conflict' } }, records: before };

      expect(actual).toEqual(expected);
    },
  );

  test.each([
    ['an unknown error code', { ...FAILURE, errorCode: 'BOOM' }],
    ['an error message field', { ...FAILURE, message: 'to bob@example.com' }],
    ['an execution id with spaces', { ...FAILURE, executionId: 'exec 1' }],
    ['a workflow name with a line break', { ...FAILURE, workflowName: 'a\nb' }],
  ])('given %s, should answer 400 and record nothing', async (_label, body) => {
    const { t } = await setup();

    const response = await send(t, FAILURES, body);
    const actual = { response, records: (await readFailures(t)).length };
    const expected = { response: { status: 400, body: { error: 'invalid_request' } }, records: 0 };

    expect(actual).toEqual(expected);
  });
});
