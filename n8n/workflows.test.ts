/**
 * Runs the Code nodes of the exported workflows with n8n's globals stubbed, and checks what they
 * sign and verify with Convex's own signing code (itself pinned to the shared vectors), body
 * parsers and routes.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { NOTIFICATION_TYPES } from '../convex/model/notifications.ts';
import { CANCEL_REASONS, DECLINE_REASONS } from '../convex/model/requests.ts';
import { signRequest, verifyRequest } from '../convex/model/signing.ts';
import SHARED from '../convex/model/signing.vectors.json' with { type: 'json' };
import {
  parseClaimBody,
  parseCompleteBody,
  parseOverdueLoansBody,
  parseWorkflowFailureBody,
} from '../convex/model/webhooks.ts';

type Node = Readonly<{
  name: string;
  type: string;
  parameters: Readonly<Record<string, unknown>>;
  retryOnFail?: boolean;
  onError?: string;
  credentials?: Readonly<Record<string, unknown>>;
}>;

type Connections = Readonly<
  Record<string, Readonly<{ main: readonly (readonly Readonly<{ node: string }>[])[] }>>
>;

type Workflow = Readonly<{
  id: string;
  name: string;
  nodes: readonly Node[];
  connections: Connections;
  settings: Readonly<{
    errorWorkflow?: string;
    timezone?: string;
    callerPolicy?: string;
    callerIds?: string;
  }>;
}>;

const readWorkflow = (name: string): Workflow =>
  JSON.parse(
    readFileSync(new URL(`./workflows/${name}.json`, import.meta.url), 'utf8'),
  ) as Workflow;

const NOTIFICATION = readWorkflow('request-notification');
const REMINDERS = readWorkflow('overdue-reminders');
const REMINDER_SEND = readWorkflow('overdue-reminder-send');
const ERRORS = readWorkflow('error-handler');
const WORKFLOWS = [NOTIFICATION, REMINDERS, REMINDER_SEND, ERRORS];

/** The nodes each output of a node leads to, by output index. */
const outputsOf = (workflow: Workflow, nodeName: string): readonly (readonly string[])[] =>
  (workflow.connections[nodeName]?.main ?? []).map((targets) => targets.map(({ node }) => node));

const codeOf = (workflow: Workflow, nodeName: string): string => {
  const node = workflow.nodes.find(({ name }) => name === nodeName);
  const code = node?.parameters.jsCode;
  if (typeof code !== 'string') throw new Error(`No Code node "${nodeName}"`);
  return code;
};

type Item = Readonly<{ json: Readonly<Record<string, unknown>> }>;

type Context = Readonly<{
  env?: Readonly<Record<string, string>>;
  input?: readonly Item[];
  nodes?: Readonly<Record<string, Item>>;
  binary?: Uint8Array | null;
}>;

// eslint-disable-next-line @typescript-eslint/no-empty-function -- the constructor of async functions
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (
  ...args: readonly string[]
) => (...values: readonly unknown[]) => Promise<unknown>;

const nodeRequire = createRequire(import.meta.url);

/** Runs a Code node's source the way n8n does, with the globals it uses. */
const runCode = (code: string, { env = {}, input = [], nodes = {}, binary }: Context = {}) => {
  const first = input[0] ?? { json: {} };
  const fn = new AsyncFunction('require', '$env', '$input', '$json', '$', code);
  const self = {
    helpers: {
      getBinaryDataBuffer: () => Promise.resolve(Buffer.from(binary ?? new Uint8Array())),
    },
  };
  const $ = (name: string) => {
    const item = nodes[name];
    if (item === undefined) throw new Error(`No node output for "${name}"`);
    return { first: () => item, item };
  };
  // n8n keeps a raw request body as the binary property `data`; null means it kept none.
  const withBinary = binary === null ? first : { ...first, binary: { data: {} } };
  return fn.call(
    self,
    nodeRequire,
    env,
    { first: () => withBinary, item: withBinary, all: () => input },
    first.json,
    $,
  );
};

// The vector secret is public and deliberately shorter than the 64 characters Convex and n8n
// require, so it can never work in a deployment. Code nodes run with this long test secret and
// are checked against signRequest / verifyRequest, which signing.test.ts pins to the vectors.
const TEST_SECRET = 'test-only-secret-'.padEnd(64, 'z');
const NOW_SECONDS = 1_800_000_000;
const APP_URL = 'https://lendloop.example';
const APP_ENV = { LENDLOOP_APP_URL: APP_URL };

const PAYLOAD = {
  eventKey: 'notify:r1:approved',
  type: 'request.approved',
  recipient: { email: 'bob@example.com', firstName: 'Bob' },
  tool: { name: 'Débroussailleuse ✓' },
  dates: { start: '2027-01-10', end: '2027-01-12' },
};
const PAYLOAD_TEXT = JSON.stringify(PAYLOAD);
const WEBHOOK_PATH = '/webhook/request-notification';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW_SECONDS * 1000);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('request-notification "Verify signature"', () => {
  const signed = ({
    body = PAYLOAD_TEXT,
    path = WEBHOOK_PATH,
    secret = TEST_SECRET,
  }: Readonly<{ body?: string; path?: string; secret?: string }> = {}) =>
    signRequest({
      secret,
      now: NOW_SECONDS * 1000,
      method: 'POST',
      path,
      body: new TextEncoder().encode(body),
    });

  const verify = async ({
    headers,
    body = PAYLOAD_TEXT,
    secret = TEST_SECRET,
    binary,
  }: Readonly<{
    headers?: Readonly<Record<string, string | undefined>>;
    body?: string;
    secret?: string;
    binary?: null;
  }> = {}) => {
    const { timestamp, signature } = await signed();
    return runCode(codeOf(NOTIFICATION, 'Verify signature'), {
      env: { N8N_WEBHOOK_SECRET: secret, ...APP_ENV },
      input: [
        {
          json: {
            headers: {
              'x-lendloop-timestamp': timestamp,
              'x-lendloop-signature': signature,
              ...headers,
            },
          },
        },
      ],
      binary: binary === null ? null : new TextEncoder().encode(body),
    });
  };

  test('given a body Convex signed, should accept it and pass the payload on', async () => {
    const actual = await verify();
    const expected = [{ json: { valid: true, payload: PAYLOAD } }];

    expect(actual).toEqual(expected);
  });

  test('given the shared Convex-to-n8n vector, should agree with Convex on its signature', async () => {
    const [, toN8n] = SHARED.vectors;

    const actual = await signRequest({
      secret: SHARED.secret,
      now: Number(toN8n?.timestamp) * 1000,
      method: 'POST',
      path: WEBHOOK_PATH,
      body: new TextEncoder().encode(toN8n?.body),
    });
    const expected = { timestamp: toN8n?.timestamp, signature: toN8n?.signature };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['a tampered body', { body: PAYLOAD_TEXT.replace('Bob', 'Eve') }, 'mismatch'],
    ['a wrong secret', { secret: 'x'.repeat(64) }, 'mismatch'],
    ['a missing signature', { headers: { 'x-lendloop-signature': undefined } }, 'missing_header'],
    [
      'a decimal timestamp',
      { headers: { 'x-lendloop-timestamp': `${String(NOW_SECONDS)}.0` } },
      'malformed_timestamp',
    ],
    [
      'an upper-case signature',
      { headers: { 'x-lendloop-signature': `v1=${'A'.repeat(64)}` } },
      'malformed_signature',
    ],
    ['no raw body (a multipart request)', { binary: null }, 'missing_body'],
  ] as const)('given %s, should reject it without throwing', async (_label, overrides, reason) => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    const actual = await verify(overrides);
    const expected = [{ json: { valid: false, reason } }];

    expect(actual).toEqual(expected);
  });

  test('given a signature for another path, should reject it', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const other = await signed({ path: '/n8n/deliveries/claim' });

    const actual = await verify({ headers: { 'x-lendloop-signature': other.signature } });
    const expected = [{ json: { valid: false, reason: 'mismatch' } }];

    expect(actual).toEqual(expected);
  });

  test('given a rejected request, should log only the reason code', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await verify({ body: PAYLOAD_TEXT.replace('Bob', 'Eve') });
    const actual = log.mock.calls;
    const expected = [[JSON.stringify({ event: 'webhook_rejected', reason: 'mismatch' })]];

    expect(actual).toEqual(expected);
  });

  test('given a signature 6 minutes old, should reject it as stale', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { timestamp, signature } = await signed();
    vi.setSystemTime((NOW_SECONDS + 360) * 1000);

    const actual = await verify({
      headers: { 'x-lendloop-timestamp': timestamp, 'x-lendloop-signature': signature },
    });
    const expected = [{ json: { valid: false, reason: 'stale_timestamp' } }];

    expect(actual).toEqual(expected);
  });

  test('given a signed body that breaks the payload contract, should fail loudly', async () => {
    const body = JSON.stringify({ ...PAYLOAD, dates: undefined });
    const { timestamp, signature } = await signed({ body });

    const actual = verify({
      body,
      headers: { 'x-lendloop-timestamp': timestamp, 'x-lendloop-signature': signature },
    });

    await expect(actual).rejects.toThrow('Notification payload does not match the contract');
  });

  const LENDER = {
    eventKey: 'notify:x',
    recipient: { email: 'bob@example.com', firstName: 'Bob' },
  };

  test.each([
    ['a Trusted Lender mark', { ...LENDER, type: 'trusted_lender.marked' }],
    ['a removed listing', { ...LENDER, type: 'listing.removed', tool: { name: 'Drill' } }],
  ])(
    'given a signed lender notice for %s, should accept it without dates',
    async (_label, payload) => {
      const body = JSON.stringify(payload);
      const { timestamp, signature } = await signed({ body });

      const actual = await verify({
        body,
        headers: { 'x-lendloop-timestamp': timestamp, 'x-lendloop-signature': signature },
      });
      const expected = [{ json: { valid: true, payload } }];

      expect(actual).toEqual(expected);
    },
  );

  test.each([
    ['a removed listing without its tool', { ...LENDER, type: 'listing.removed' }],
    ['an unknown type', { ...LENDER, type: 'trusted_lender.revoked' }],
  ])('given a signed lender notice with %s, should fail loudly', async (_label, payload) => {
    const body = JSON.stringify(payload);
    const { timestamp, signature } = await signed({ body });

    const actual = verify({
      body,
      headers: { 'x-lendloop-timestamp': timestamp, 'x-lendloop-signature': signature },
    });

    await expect(actual).rejects.toThrow('Notification payload does not match the contract');
  });

  test.each([
    ['a short secret', 'short'],
    ['the public vector secret', SHARED.secret],
  ])('given %s in the environment, should fail loudly', async (_label, secret) => {
    const actual = verify({ secret });

    await expect(actual).rejects.toThrow('The notification webhook secret is not configured');
  });
});

const ROUTES = [
  ...readFileSync(new URL('../convex/http.ts', import.meta.url), 'utf8').matchAll(
    /http\.route\(\{ path: '([^']+)'/g,
  ),
].map(([, path]) => path);

const PARSERS: Readonly<Record<string, (value: unknown) => unknown>> = {
  '/n8n/deliveries/claim': parseClaimBody,
  '/n8n/deliveries/complete': parseCompleteBody,
  '/n8n/overdue-loans': parseOverdueLoansBody,
  '/n8n/workflow-failures': parseWorkflowFailureBody,
};

const LOAN = {
  requestId: 'jd7abc',
  borrower: { email: 'bob@example.com', firstName: 'Bob' },
  toolName: 'Drill',
  dueDate: '2027-01-08',
  daysOverdue: 2,
};
const FAILURE = {
  executionId: '231',
  workflowName: 'request-notification',
  failedNode: 'Send email',
  errorCode: 'SMTP_FAILED',
};

/** Every node that signs a request to Convex, with the n8n data it reads. */
const SIGNERS = {
  'request-notification': {
    workflow: NOTIFICATION,
    nodes: {
      'Sign claim': { nodes: { 'Verify signature': { json: { valid: true, payload: PAYLOAD } } } },
      'Sign completion': {
        nodes: { 'Verify signature': { json: { valid: true, payload: PAYLOAD } } },
      },
    },
  },
  'overdue-reminders': {
    workflow: REMINDERS,
    nodes: { 'Sign page request': { input: [{ json: { nextCursor: 'page-2' } }] } },
  },
  'overdue-reminder-send': {
    workflow: REMINDER_SEND,
    nodes: {
      'Sign reminder claim': { input: [{ json: LOAN }] },
      'Sign reminder completion': {
        nodes: { 'Render reminder': { json: { eventKey: 'reminder:jd7abc:2027-01-10' } } },
      },
    },
  },
  'error-handler': {
    workflow: ERRORS,
    nodes: { 'Sign failure report': { nodes: { 'Classify failure': { json: FAILURE } } } },
  },
} satisfies Readonly<
  Record<string, Readonly<{ workflow: Workflow; nodes: Readonly<Record<string, Context>> }>>
>;

const SIGNER_ROWS = Object.entries(SIGNERS).flatMap(([workflowName, { workflow, nodes }]) =>
  Object.entries(nodes).map(([node, context]) => [workflowName, node, workflow, context] as const),
);

/** The Convex path of the HTTP node a signing node feeds. */
const targetPath = (workflow: Workflow, signer: string): string => {
  const [next] = outputsOf(workflow, signer)[0] ?? [];
  const url = workflow.nodes.find(({ name }) => name === next)?.parameters.url;
  return typeof url === 'string' ? url.replace('={{ $env.CONVEX_SITE_URL }}', '') : '';
};

describe('signing requests to Convex', () => {
  test('given the shared n8n-to-Convex vector, should agree with Convex on its signature', async () => {
    const [toConvex] = SHARED.vectors;

    const actual = await signRequest({
      secret: SHARED.secret,
      now: Number(toConvex?.timestamp) * 1000,
      method: 'POST',
      path: toConvex?.path ?? '',
      body: new TextEncoder().encode(toConvex?.body),
    });
    const expected = { timestamp: toConvex?.timestamp, signature: toConvex?.signature };

    expect(actual).toEqual(expected);
  });

  test.each(SIGNER_ROWS)(
    'given %s "%s", should sign a body Convex verifies and parses for the route it calls',
    async (_name, node, workflow, context) => {
      const path = targetPath(workflow, node);
      const result = (await runCode(codeOf(workflow, node), {
        ...context,
        env: { CONVEX_WEBHOOK_SECRET: TEST_SECRET, ...APP_ENV },
      })) as Item | readonly Item[];
      const json = (Array.isArray(result) ? result[0] : result)?.json ?? {};
      const body = String(json.body);

      const actual = {
        routed: ROUTES.includes(path),
        verified: await verifyRequest({
          secret: TEST_SECRET,
          now: NOW_SECONDS * 1000,
          headers: { timestamp: String(json.timestamp), signature: String(json.signature) },
          method: 'POST',
          path,
          body: new TextEncoder().encode(body),
        }),
        parsed: PARSERS[path] !== undefined && PARSERS[path](JSON.parse(body)) !== null,
      };
      const expected = { routed: true, verified: { ok: true }, parsed: true };

      expect(actual).toEqual(expected);
    },
  );

  test.each(SIGNER_ROWS)(
    'given %s "%s" without a long secret, should fail loudly',
    async (_name, node, workflow) => {
      const actual = runCode(codeOf(workflow, node), { env: { CONVEX_WEBHOOK_SECRET: 'short' } });

      await expect(actual).rejects.toThrow('CONVEX_WEBHOOK_SECRET is not configured');
    },
  );

  test('given the reminder claim, should sign exactly the loan id and keep the loan for later nodes', async () => {
    const result = (await runCode(codeOf(REMINDER_SEND, 'Sign reminder claim'), {
      env: { CONVEX_WEBHOOK_SECRET: TEST_SECRET, ...APP_ENV },
      input: [{ json: LOAN }],
    })) as Item;

    const actual = { body: result.json.body, loan: result.json.loan };
    const expected = {
      body: JSON.stringify({ kind: 'overdue_reminder', requestId: 'jd7abc' }),
      loan: LOAN,
    };

    expect(actual).toEqual(expected);
  });

  test('given a page that came back with a cursor, should ask for the next page with it', async () => {
    const result = (await runCode(codeOf(REMINDERS, 'Sign page request'), {
      env: { CONVEX_WEBHOOK_SECRET: TEST_SECRET },
      input: [{ json: { nextCursor: 'page-2' } }],
    })) as readonly Item[];

    const actual = result[0]?.json.body;
    const expected = JSON.stringify({ cursor: 'page-2' });

    expect(actual).toEqual(expected);
  });

  test('given the first page, should ask for it with a null cursor', async () => {
    const result = (await runCode(codeOf(REMINDERS, 'Sign page request'), {
      env: { CONVEX_WEBHOOK_SECRET: TEST_SECRET },
      input: [{ json: {} }],
    })) as readonly Item[];

    const actual = result[0]?.json.body;
    const expected = JSON.stringify({ cursor: null });

    expect(actual).toEqual(expected);
  });
});

describe('workflow wiring', () => {
  test.each([
    [NOTIFICATION.name, NOTIFICATION, 'Signature valid?', [['Sign claim'], ['Respond 401']]],
    [
      NOTIFICATION.name,
      NOTIFICATION,
      'Claim decision',
      [['Render email'], ['Respond 200 skipped'], ['Respond 503 busy']],
    ],
    [NOTIFICATION.name, NOTIFICATION, 'Convex: complete', [['Respond 200 sent']]],
    [REMINDERS.name, REMINDERS, 'Convex: overdue loans', [['Split loans', 'More pages?']]],
    [REMINDERS.name, REMINDERS, 'More pages?', [['Sign page request']]],
    [REMINDERS.name, REMINDERS, 'Split loans', [['Send each reminder']]],
    [REMINDER_SEND.name, REMINDER_SEND, 'Claimed?', [['Render reminder']]],
    [ERRORS.name, ERRORS, 'Classify failure', [['Send operator alert']]],
    [
      ERRORS.name,
      ERRORS,
      'Send operator alert',
      [['Sign failure report'], ['Sign failure report']],
    ],
  ] as const)(
    'given %s "%s", should lead to the expected nodes',
    (_name, workflow, node, outputs) => {
      const actual = outputsOf(workflow, node);
      const expected = outputs;

      expect(actual).toEqual(expected);
    },
  );

  test.each([
    [{ nextCursor: 'page-2' }, true],
    [{ nextCursor: null }, false],
    [{}, false],
  ])('given a page with %o, should decide whether to fetch more: %s', (page, more) => {
    const node = REMINDERS.nodes.find(({ name }) => name === 'More pages?');
    const conditions = node?.parameters.conditions as
      Readonly<{ conditions: readonly Readonly<{ leftValue: string }>[] }> | undefined;
    const expression = conditions?.conditions[0]?.leftValue ?? '';
    const evaluate = new Function(
      '$json',
      `return ${expression.replace(/^=\{\{(.*)\}\}$/s, '$1')};`,
    );

    const actual = evaluate(page) as unknown;
    const expected = more;

    expect(actual).toEqual(expected);
  });

  test('given the reminder sub-workflow, should accept calls only from the daily run', () => {
    const actual = {
      callerPolicy: REMINDER_SEND.settings.callerPolicy,
      callerIds: REMINDER_SEND.settings.callerIds,
    };
    const expected = { callerPolicy: 'workflowsFromAList', callerIds: REMINDERS.id };

    expect(actual).toEqual(expected);
  });

  test('given the daily run, should start one reminder run per loan without waiting for it', () => {
    const node = REMINDERS.nodes.find(({ name }) => name === 'Send each reminder');

    const actual = {
      workflowId: node?.parameters.workflowId,
      mode: node?.parameters.mode,
      options: node?.parameters.options,
    };
    const expected = {
      workflowId: { __rl: true, value: REMINDER_SEND.id, mode: 'id' },
      mode: 'each',
      options: { waitForSubWorkflow: false },
    };

    expect(actual).toEqual(expected);
  });

  test('given the operator alert, should pass failures on to the Convex record', () => {
    const node = ERRORS.nodes.find(({ name }) => name === 'Send operator alert');

    const actual = node?.onError;
    const expected = 'continueErrorOutput';

    expect(actual).toEqual(expected);
  });
});

/** A webhook call Convex signed, so "Verify signature" reaches its site-URL guard. */
const signedWebhook = async (): Promise<Context> => {
  const body = new TextEncoder().encode(PAYLOAD_TEXT);
  const { timestamp, signature } = await signRequest({
    secret: TEST_SECRET,
    now: NOW_SECONDS * 1000,
    method: 'POST',
    path: WEBHOOK_PATH,
    body,
  });
  return {
    env: { N8N_WEBHOOK_SECRET: TEST_SECRET },
    input: [
      {
        json: { headers: { 'x-lendloop-timestamp': timestamp, 'x-lendloop-signature': signature } },
      },
    ],
    binary: body,
  };
};

/** The site-URL guard each workflow runs before it claims a delivery from Convex. */
const ORIGIN_GUARDS = [
  { node: 'Verify signature', workflow: NOTIFICATION, context: signedWebhook },
  {
    node: 'Sign reminder claim',
    workflow: REMINDER_SEND,
    context: (): Promise<Context> =>
      Promise.resolve({ env: { CONVEX_WEBHOOK_SECRET: TEST_SECRET }, input: [{ json: LOAN }] }),
  },
] as const;

const GUARD_START = 'const APP_URL';
const GUARD_END = "in development');";

/** The guard's code in a node, from its first line to the end of its error message. */
const guardText = (workflow: Workflow, node: string): string | undefined => {
  const code = codeOf(workflow, node);
  const start = code.indexOf(GUARD_START);
  const end = code.indexOf(GUARD_END);
  return start < 0 || end < start ? undefined : code.slice(start, end + GUARD_END.length);
};

describe('the LENDLOOP_APP_URL guard', () => {
  test('given both workflows, should check the site URL with the same code', () => {
    const [first, second] = ORIGIN_GUARDS.map(({ node, workflow }) => guardText(workflow, node));

    const actual = { found: first !== undefined, same: first === second };
    const expected = { found: true, same: true };

    expect(actual).toEqual(expected);
  });

  test('given a bad site URL and a forged webhook call, should still answer 401 without failing', async () => {
    const actual = await runCode(codeOf(NOTIFICATION, 'Verify signature'), {
      env: { N8N_WEBHOOK_SECRET: TEST_SECRET, LENDLOOP_APP_URL: 'not a url' },
      input: [{ json: { headers: {} } }],
    });
    const expected = [{ json: { valid: false, reason: 'missing_header' } }];

    expect(actual).toEqual(expected);
  });

  describe.each(ORIGIN_GUARDS)('"$node"', ({ node, workflow, context }) => {
    const run = async (value: string | undefined) => {
      const base = await context();
      return runCode(codeOf(workflow, node), {
        ...base,
        env: { ...base.env, ...(value === undefined ? {} : { LENDLOOP_APP_URL: value }) },
      });
    };

    test.each([
      ['no site URL', undefined],
      ['a site URL with a path', `${APP_URL}/app`],
      ['a site URL with a trailing slash', `${APP_URL}/`],
      ['plain http off this machine', 'http://lendloop.example'],
      ['credentials', 'https://a:b@lendloop.example'],
      ['an empty host', 'https://.'],
      ['a host starting with a hyphen', 'https://-'],
      ['an empty host label', 'https://a..b'],
      ['port 0', `${APP_URL}:0`],
      ['a port above 65535', `${APP_URL}:65536`],
    ])('given %s, should refuse to run', async (_label, value) => {
      const actual = run(value);

      await expect(actual).rejects.toThrow('LENDLOOP_APP_URL must be a site origin');
    });

    test.each([
      ['an https origin', APP_URL],
      ['an https origin with the highest port', 'https://lendloop.example:65535'],
      ['localhost in development', 'http://localhost:3000'],
      ['127.0.0.1 in development', 'http://127.0.0.1:3000'],
    ])('given %s, should accept it', async (_label, value) => {
      const actual = await run(value).then(
        () => 'accepted',
        (error: unknown) => String(error),
      );
      const expected = 'accepted';

      expect(actual).toEqual(expected);
    });
  });
});

describe('request-notification "Render email"', () => {
  const render = (payload: Readonly<Record<string, unknown>>) =>
    runCode(codeOf(NOTIFICATION, 'Render email'), {
      env: APP_ENV,
      nodes: { 'Verify signature': { json: { valid: true, payload } } },
    });

  const MARKUP = { ...PAYLOAD, tool: { name: '<b>x</b><a href=//e>y</a>' } };

  test('given a tool name with markup, should keep it as literal plain text', async () => {
    const actual = await render(MARKUP);
    const expected = [
      {
        json: {
          to: 'bob@example.com',
          subject: 'Approved: <b>x</b><a href=//e>y</a>',
          text:
            'Hi Bob,\n\nYour request to borrow the <b>x</b><a href=//e>y</a> from 2027-01-10 to ' +
            '2027-01-12 was approved. Arrange the pick-up with the owner.\n\n' +
            `Sign in to LendLoop: ${APP_URL}/app/requests\n\nLendLoop`,
        },
      },
    ];

    expect(actual).toEqual(expected);
  });

  const SUBJECTS: Readonly<Record<string, string>> = {
    'request.created': 'New request to borrow your Drill',
    'request.approved': 'Approved: Drill',
    'request.declined:owner': 'Declined: Drill',
    'request.declined:overlap': 'Declined: Drill',
    'request.cancelled:borrower': 'Request cancelled: Drill',
    'request.cancelled:listing_removed': 'Cancelled: Drill',
    'request.cancelled:expired': 'Expired: Drill',
    'request.returned': 'Returned: Drill',
    'listing.removed': 'Listing removed: Drill',
    'trusted_lender.marked': 'You are now a Trusted Lender',
    'trusted_lender.unmarked': 'Your Trusted Lender mark was removed',
  };
  const WITH_REASONS: Readonly<Record<string, readonly string[]>> = {
    'request.declined': DECLINE_REASONS,
    'request.cancelled': CANCEL_REASONS,
  };
  // Built from the Convex constants, so a new type or reason fails here until it has a template.
  const TEMPLATE_ROWS = NOTIFICATION_TYPES.flatMap((type) =>
    (WITH_REASONS[type] ?? [undefined]).map((reason) => [type, reason] as const),
  );

  test.each(TEMPLATE_ROWS)(
    'given %s with reason %s, should use its template',
    async (type, reason) => {
      const key = reason === undefined ? type : `${type}:${reason}`;
      const result = (await render({
        ...PAYLOAD,
        type,
        tool: { name: 'Drill' },
        ...(reason === undefined ? {} : { reason }),
      })) as readonly Item[];

      const actual = result[0]?.json.subject;
      const expected = SUBJECTS[key];

      expect(actual).toEqual(expected);
    },
  );

  test.each([
    [
      'a removed listing',
      { type: 'listing.removed', tool: { name: 'Drill' } },
      'Listing removed: Drill',
      'Hi Bob,\n\nAn admin removed your Drill listing from LendLoop. Its open requests and loans ' +
        'that had not started were cancelled, and those borrowers were told. A loan in progress ' +
        'stays until the tool is returned.\n\n' +
        `Sign in to LendLoop: ${APP_URL}/app/listings\n\nLendLoop`,
    ],
    [
      'a Trusted Lender mark',
      { type: 'trusted_lender.marked' },
      'You are now a Trusted Lender',
      'Hi Bob,\n\nAn admin marked you as a Trusted Lender on LendLoop. Neighbours now see a ' +
        'Trusted Lender badge on your listings.\n\n' +
        `Sign in to LendLoop: ${APP_URL}/app/listings\n\nLendLoop`,
    ],
    [
      'a removed Trusted Lender mark',
      { type: 'trusted_lender.unmarked' },
      'Your Trusted Lender mark was removed',
      'Hi Bob,\n\nAn admin removed your Trusted Lender mark on LendLoop. Your listings no ' +
        'longer show the badge.\n\n' +
        `Sign in to LendLoop: ${APP_URL}/app/listings\n\nLendLoop`,
    ],
  ] as const)(
    'given %s with no dates, should write the lender a plain-text email',
    async (_label, fields, subject, text) => {
      const actual = await render({
        eventKey: 'notify:x',
        recipient: { email: 'bob@example.com', firstName: 'Bob' },
        ...fields,
      });
      const expected = [{ json: { to: 'bob@example.com', subject, text } }];

      expect(actual).toEqual(expected);
    },
  );

  const LINKS: Readonly<Record<string, string>> = {
    'request.created': '/app/incoming',
    'request.approved': '/app/requests',
    'request.declined:owner': '/app/requests',
    'request.declined:overlap': '/app/requests',
    'request.cancelled:borrower': '/app/incoming',
    'request.cancelled:listing_removed': '/app/requests',
    'request.cancelled:expired': '/app/requests',
    'request.returned': '/app/requests',
    'listing.removed': '/app/listings',
    'trusted_lender.marked': '/app/listings',
    'trusted_lender.unmarked': '/app/listings',
  };

  test.each(TEMPLATE_ROWS)(
    'given %s with reason %s, should end with a sign-in link to the page it is about',
    async (type, reason) => {
      const key = reason === undefined ? type : `${type}:${reason}`;
      const result = (await render({
        ...PAYLOAD,
        type,
        ...(reason === undefined ? {} : { reason }),
      })) as readonly Item[];

      const actual = String(result[0]?.json.text).split('\n\n').slice(-2);
      const expected = [`Sign in to LendLoop: ${APP_URL}${LINKS[key] ?? 'missing'}`, 'LendLoop'];

      expect(actual).toEqual(expected);
    },
  );

  test('given an unknown reason, should fail rather than send a wrong email', async () => {
    const actual = render({ ...PAYLOAD, type: 'request.declined', reason: 'other' });

    await expect(actual).rejects.toThrow('No email template for this notification');
  });
});

describe('overdue-reminder-send "Render reminder"', () => {
  test('given an overdue loan, should address the borrower in plain text', async () => {
    const actual = await runCode(codeOf(REMINDER_SEND, 'Render reminder'), {
      env: APP_ENV,
      input: [{ json: { decision: 'proceed', eventKey: 'reminder:jd7abc:2027-01-10' } }],
      nodes: { 'Sign reminder claim': { json: { loan: { ...LOAN, toolName: '<i>Drill</i>' } } } },
    });
    const expected = {
      json: {
        eventKey: 'reminder:jd7abc:2027-01-10',
        to: 'bob@example.com',
        subject: 'Reminder: please return the <i>Drill</i>',
        text:
          'Hi Bob,\n\nThe <i>Drill</i> you borrowed was due back on 2027-01-08, 2 days ago. ' +
          'Please return it to the owner, who will mark it returned in LendLoop.\n\n' +
          `Sign in to LendLoop: ${APP_URL}/app/requests\n\nLendLoop`,
      },
    };

    expect(actual).toEqual(expected);
  });
});

describe('error-handler "Classify failure"', () => {
  const classify = (json: Readonly<Record<string, unknown>>) =>
    runCode(codeOf(ERRORS, 'Classify failure'), { input: [{ json }] });

  test.each([
    ['n8n-nodes-base.emailSend', 'SMTP_FAILED'],
    ['n8n-nodes-base.httpRequest', 'CONVEX_HTTP_FAILED'],
    ['n8n-nodes-base.code', 'CODE_FAILED'],
    ['n8n-nodes-base.scheduleTrigger', 'TRIGGER_FAILED'],
    ['n8n-nodes-base.executeWorkflowTrigger', 'TRIGGER_FAILED'],
    ['n8n-nodes-base.set', 'UNKNOWN'],
  ])('given a failed %s node, should report %s and no message', async (type, errorCode) => {
    const actual = await classify({
      execution: {
        id: '231',
        lastNodeExecuted: 'Send email',
        error: { message: 'Mail to bob@example.com failed', node: { name: 'Send email', type } },
      },
      workflow: { id: 'w1', name: 'request-notification' },
    });
    const expected = [
      {
        json: {
          executionId: '231',
          workflowName: 'request-notification',
          failedNode: 'Send email',
          errorCode,
        },
      },
    ];

    expect(actual).toEqual(expected);
  });

  test('given a trigger failure with no execution, should invent a safe execution id', async () => {
    vi.setSystemTime(1_800_000_000_000);

    const actual = await classify({
      trigger: {
        error: { node: { name: 'Every day at 08:00', type: 'n8n-nodes-base.scheduleTrigger' } },
      },
      workflow: { name: 'overdue-reminders\nInjected:\u200b yes\u202e' },
    });
    const expected = [
      {
        json: {
          executionId: 'trigger-1800000000000',
          workflowName: 'overdue-reminders Injected:  yes',
          failedNode: 'Every day at 08:00',
          errorCode: 'TRIGGER_FAILED',
        },
      },
    ];

    expect(actual).toEqual(expected);
  });
});

describe('workflow settings', () => {
  test('given the business workflows, should route failures to the error-handler workflow', () => {
    const business = [NOTIFICATION, REMINDERS, REMINDER_SEND];

    const actual = business.map(({ settings }) => settings.errorWorkflow);
    const expected = business.map(() => ERRORS.id);

    expect(actual).toEqual(expected);
  });

  test('given every email node, should send plain text with retries and a credential reference', () => {
    const emails = WORKFLOWS.flatMap(({ nodes }) =>
      nodes.filter(({ type }) => type === 'n8n-nodes-base.emailSend'),
    );

    const actual = emails.map(({ parameters, retryOnFail, credentials }) => ({
      format: parameters.emailFormat,
      retryOnFail,
      credentials,
    }));
    const expected = emails.map(() => ({
      format: 'text',
      retryOnFail: true,
      credentials: { smtp: { id: 'lendloopSmtp0001', name: 'LendLoop SMTP' } },
    }));

    expect(actual).toEqual(expected);
  });

  test('given the notification webhook, should keep the raw body and answer from its own nodes', () => {
    const webhook = NOTIFICATION.nodes.find(({ type }) => type === 'n8n-nodes-base.webhook');

    const actual = {
      path: webhook?.parameters.path,
      responseMode: webhook?.parameters.responseMode,
      options: webhook?.parameters.options,
    };
    const expected = {
      path: 'request-notification',
      responseMode: 'responseNode',
      options: { rawBody: true },
    };

    expect(actual).toEqual(expected);
  });
});
