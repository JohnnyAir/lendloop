/**
 * Runs the Code nodes of the exported workflows with n8n's globals stubbed, so the signing and
 * verification that n8n performs are checked against the same shared vectors as Convex.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import SHARED from '../convex/model/signing.vectors.json' with { type: 'json' };

type Node = Readonly<{
  name: string;
  type: string;
  parameters: Readonly<Record<string, unknown>>;
  retryOnFail?: boolean;
  credentials?: Readonly<Record<string, unknown>>;
}>;

type Workflow = Readonly<{
  id: string;
  name: string;
  nodes: readonly Node[];
  settings: Readonly<{ errorWorkflow?: string; timezone?: string }>;
}>;

const readWorkflow = (name: string): Workflow =>
  JSON.parse(
    readFileSync(new URL(`./workflows/${name}.json`, import.meta.url), 'utf8'),
  ) as Workflow;

const NOTIFICATION = readWorkflow('request-notification');
const REMINDERS = readWorkflow('overdue-reminders');
const ERRORS = readWorkflow('error-handler');
const WORKFLOWS = [NOTIFICATION, REMINDERS, ERRORS];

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
  binary?: Uint8Array;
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
  return fn.call(
    self,
    nodeRequire,
    env,
    { first: () => first, item: first, all: () => input },
    first.json,
    $,
  );
};

const [TO_CONVEX, TO_N8N] = SHARED.vectors;
if (TO_CONVEX === undefined || TO_N8N === undefined) throw new Error('Missing shared vectors');

const LONG_SECRET = SHARED.secret;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('request-notification "Verify signature"', () => {
  const verify = ({
    timestamp = TO_N8N.timestamp,
    signature = TO_N8N.signature,
    body = TO_N8N.body,
    secret = LONG_SECRET,
  } = {}) =>
    runCode(codeOf(NOTIFICATION, 'Verify signature'), {
      env: { N8N_WEBHOOK_SECRET: secret },
      input: [
        {
          json: {
            headers: { 'x-lendloop-timestamp': timestamp, 'x-lendloop-signature': signature },
          },
        },
      ],
      binary: new TextEncoder().encode(body),
    });

  test('given the shared vector, should accept it and pass the payload on', async () => {
    vi.setSystemTime(Number(TO_N8N.timestamp) * 1000);

    const actual = await verify();
    const expected = [{ json: { valid: true, payload: JSON.parse(TO_N8N.body) as unknown } }];

    expect(actual).toEqual(expected);
  });

  test.each([
    ['a tampered body', { body: TO_N8N.body.replace('Bob', 'Eve') }, 'mismatch'],
    ['a wrong secret', { secret: 'x'.repeat(64) }, 'mismatch'],
    ['a signature for the Convex path', { signature: TO_CONVEX.signature }, 'mismatch'],
    ['a missing signature', { signature: null as unknown as string }, 'missing_header'],
    ['a decimal timestamp', { timestamp: `${TO_N8N.timestamp}.0` }, 'malformed_timestamp'],
    [
      'an upper-case signature',
      { signature: TO_N8N.signature.toUpperCase() },
      'malformed_signature',
    ],
  ])('given %s, should reject it without throwing', async (_label, overrides, reason) => {
    vi.setSystemTime(Number(TO_N8N.timestamp) * 1000);

    const actual = await verify(overrides);
    const expected = [{ json: { valid: false, reason } }];

    expect(actual).toEqual(expected);
  });

  test('given a signature 6 minutes old, should reject it as stale', async () => {
    vi.setSystemTime((Number(TO_N8N.timestamp) + 360) * 1000);

    const actual = await verify();
    const expected = [{ json: { valid: false, reason: 'stale_timestamp' } }];

    expect(actual).toEqual(expected);
  });

  test('given a short secret in the environment, should fail loudly', async () => {
    vi.setSystemTime(Number(TO_N8N.timestamp) * 1000);

    const actual = verify({ secret: 'short' });

    await expect(actual).rejects.toThrow('The notification webhook secret is not configured');
  });
});

describe('signing requests to Convex', () => {
  test('given the shared vector, should produce its exact body, timestamp and signature', async () => {
    vi.setSystemTime(Number(TO_CONVEX.timestamp) * 1000);
    const loan = { requestId: 'jd7abc', toolName: 'Drill' };

    const actual = await runCode(codeOf(REMINDERS, 'Sign reminder claim'), {
      env: { CONVEX_WEBHOOK_SECRET: LONG_SECRET },
      input: [{ json: loan }],
    });
    const expected = {
      json: {
        body: TO_CONVEX.body,
        timestamp: TO_CONVEX.timestamp,
        signature: TO_CONVEX.signature,
        loan,
      },
    };

    expect(actual).toEqual(expected);
  });

  test.each([
    [NOTIFICATION, 'Sign claim'],
    [NOTIFICATION, 'Sign completion'],
    [REMINDERS, 'Sign page request'],
    [REMINDERS, 'Sign reminder claim'],
    [REMINDERS, 'Sign reminder completion'],
    [ERRORS, 'Sign failure report'],
  ])('given %s "%s" without a long secret, should fail loudly', async (workflow, node) => {
    const actual = runCode(codeOf(workflow, node), { env: { CONVEX_WEBHOOK_SECRET: 'short' } });

    await expect(actual).rejects.toThrow('CONVEX_WEBHOOK_SECRET is not configured');
  });
});

describe('request-notification "Render email"', () => {
  const render = (payload: Readonly<Record<string, unknown>>) =>
    runCode(codeOf(NOTIFICATION, 'Render email'), {
      nodes: { 'Verify signature': { json: { valid: true, payload } } },
    });

  const PAYLOAD = {
    eventKey: 'notify:r1:approved',
    type: 'request.approved',
    recipient: { email: 'bob@example.com', firstName: 'Bob' },
    tool: { name: '<b>x</b><a href=//e>y</a>' },
    dates: { start: '2027-01-10', end: '2027-01-12' },
  };

  test('given a tool name with markup, should keep it as literal plain text', async () => {
    const actual = await render(PAYLOAD);
    const expected = [
      {
        json: {
          to: 'bob@example.com',
          subject: 'Approved: <b>x</b><a href=//e>y</a>',
          text:
            'Hi Bob,\n\nYour request to borrow the <b>x</b><a href=//e>y</a> from 2027-01-10 to ' +
            '2027-01-12 was approved. Arrange the pick-up with the owner.\n\nLendLoop',
        },
      },
    ];

    expect(actual).toEqual(expected);
  });

  test.each([
    ['request.created', undefined],
    ['request.approved', undefined],
    ['request.declined', 'owner'],
    ['request.declined', 'overlap'],
    ['request.cancelled', 'borrower'],
    ['request.cancelled', 'listing_removed'],
    ['request.cancelled', 'expired'],
    ['request.returned', undefined],
  ])('given %s with reason %s, should have a template', async (type, reason) => {
    const result = (await render({
      ...PAYLOAD,
      type,
      ...(reason === undefined ? {} : { reason }),
    })) as readonly Item[];

    const actual = typeof result[0]?.json.subject;
    const expected = 'string';

    expect(actual).toEqual(expected);
  });

  test('given an unknown reason, should fail rather than send a wrong email', async () => {
    const actual = render({ ...PAYLOAD, type: 'request.declined', reason: 'other' });

    await expect(actual).rejects.toThrow('No email template for this notification');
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
      workflow: { name: 'overdue-reminders\nInjected: yes' },
    });
    const expected = [
      {
        json: {
          executionId: 'trigger-1800000000000',
          workflowName: 'overdue-reminders Injected: yes',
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
    const actual = [NOTIFICATION, REMINDERS].map(({ settings }) => settings.errorWorkflow);
    const expected = [ERRORS.id, ERRORS.id];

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
