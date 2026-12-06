import { describe, expect, test } from 'vitest';
import type { WorkflowNode } from './n8n-workflows.ts';
import { checkWorkflow, checkWorkflowText } from './n8n-workflows.ts';

const FAKE_RANDOM = 'f3Kd9Qp2Zx7Lm4Vb8Nc1Rt6Y';

const createHttpNode = ({
  parameters = {},
  retryOnFail = true,
  credentials = {},
}: Pick<WorkflowNode, 'parameters' | 'retryOnFail' | 'credentials'> = {}): WorkflowNode => ({
  name: 'Call Convex',
  type: 'n8n-nodes-base.httpRequest',
  retryOnFail,
  parameters,
  credentials,
});

const createWorkflow = ({
  nodes = [createHttpNode()] as readonly WorkflowNode[],
  pinData = {},
  errorWorkflow = 'error-handler',
} = {}) => ({ nodes, pinData, settings: { errorWorkflow } });

const createHeaderWorkflow = (value: string) =>
  createWorkflow({
    nodes: [
      createHttpNode({
        parameters: { headerParameters: { parameters: [{ name: 'Authorization', value }] } },
      }),
    ],
  });

const HEADER_VIOLATION =
  'node "Call Convex" parameters.headerParameters.parameters[0]: literal value for a sensitive header/field';

describe('checkWorkflow', () => {
  test('given a clean workflow, should report nothing', () => {
    const actual = checkWorkflow(createWorkflow());
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });

  test('given a literal Authorization header, should report it', () => {
    const actual = checkWorkflow(
      createWorkflow({
        nodes: [
          createHttpNode({
            parameters: {
              headerParameters: { parameters: [{ name: 'Authorization', value: 'Bearer abc' }] },
            },
          }),
        ],
      }),
    );
    const expected = [
      'node "Call Convex" parameters.headerParameters.parameters[0]: literal value for a sensitive header/field',
    ];

    expect(actual).toEqual(expected);
  });

  test('given a header value taken from an expression, should report nothing', () => {
    const actual = checkWorkflow(
      createWorkflow({
        nodes: [
          createHttpNode({
            parameters: {
              headerParameters: {
                parameters: [{ name: 'X-LendLoop-Signature', value: '={{ $json.signature }}' }],
              },
            },
          }),
        ],
      }),
    );
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });

  test('given a secret-shaped value in a parameter, should report it', () => {
    const actual = checkWorkflow(
      createWorkflow({
        nodes: [createHttpNode({ parameters: { body: `API_KEY=${FAKE_RANDOM}` } })],
      }),
    );
    const expected = ['node "Call Convex" parameters.body: value looks like a secret'];

    expect(actual).toEqual(expected);
  });

  test('given an expression with a literal secret outside the braces, should report it', () => {
    const actual = checkWorkflow(createHeaderWorkflow(`=Bearer ${FAKE_RANDOM}`));
    const expected = [HEADER_VIOLATION];

    expect(actual).toEqual(expected);
  });

  test('given a quoted secret inside the braces, should report it', () => {
    const actual = [`={{ "Bearer ${FAKE_RANDOM}" }}`, `={{ "Bearer " + '${FAKE_RANDOM}' }}`].map(
      (value) => checkWorkflow(createHeaderWorkflow(value)),
    );
    const expected = [[HEADER_VIOLATION], [HEADER_VIOLATION]];

    expect(actual).toEqual(expected);
  });

  test('given a URL expression in a sensitive field, should not mistake the URL for a secret', () => {
    const actual = checkWorkflow(
      createWorkflow({
        nodes: [
          createHttpNode({
            parameters: { tokenUrl: '=https://happy-otter-123.convex.site/token/{{ $json.id }}' },
          }),
        ],
      }),
    );
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });

  test('given a random value in an expression URL path or query, should report it', () => {
    const actual = [
      `=https://x.convex.site/hook?key=${FAKE_RANDOM}`,
      `=https://api.example.com/bot123456:${FAKE_RANDOM}/send`,
      `=https://user:${FAKE_RANDOM}@api.example.com/`,
    ].map((tokenUrl) =>
      checkWorkflow(createWorkflow({ nodes: [createHttpNode({ parameters: { tokenUrl } })] })),
    );
    const expected = [1, 2, 3].map(() => [
      'node "Call Convex" parameters.tokenUrl: literal value in a sensitive field',
    ]);

    expect(actual).toEqual(expected);
  });

  test('given a node with continueOnFail, should report it', () => {
    const actual = checkWorkflow(
      createWorkflow({ nodes: [{ ...createHttpNode(), continueOnFail: true }] }),
    );
    const expected = [
      'node "Call Convex": failures must stop the workflow so the error workflow runs',
    ];

    expect(actual).toEqual(expected);
  });

  test('given an expression whose only literal text is a scheme, should report nothing', () => {
    const actual = checkWorkflow(
      createWorkflow({
        nodes: [
          createHttpNode({
            parameters: {
              headerParameters: {
                parameters: [{ name: 'Authorization', value: '=Bearer {{ $credentials.token }}' }],
              },
            },
          }),
        ],
      }),
    );
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });

  test('given a literal in a sensitive parameter key, should report it', () => {
    const actual = checkWorkflow(
      createWorkflow({ nodes: [createHttpNode({ parameters: { apiKey: 'abc' } })] }),
    );
    const expected = ['node "Call Convex" parameters.apiKey: literal value in a sensitive field'];

    expect(actual).toEqual(expected);
  });

  test('given a Code node with a hard-coded key, should report it', () => {
    const actual = checkWorkflow(
      createWorkflow({
        nodes: [
          {
            name: 'Verify',
            type: 'n8n-nodes-base.code',
            parameters: { jsCode: `const key = '${FAKE_RANDOM}';` },
          },
        ],
      }),
    );
    const expected = ['node "Verify" parameters.jsCode: code contains a secret-like literal'];

    expect(actual).toEqual(expected);
  });

  test('given a node that continues on error, should report it', () => {
    const actual = checkWorkflow(
      createWorkflow({
        nodes: [{ ...createHttpNode(), onError: 'continueRegularOutput' }],
      }),
    );
    const expected = [
      'node "Call Convex": failures must stop the workflow so the error workflow runs',
    ];

    expect(actual).toEqual(expected);
  });

  const ERROR_TRIGGER_NODE: WorkflowNode = {
    name: 'Error Trigger',
    type: 'n8n-nodes-base.errorTrigger',
  };
  const REPORT_NODE: WorkflowNode = { name: 'Report failure', type: 'n8n-nodes-base.code' };
  const SWALLOWED = [
    'node "Call Convex": failures must stop the workflow so the error workflow runs',
  ];

  test('given the error workflow sending errors to a connected error output, should accept it', () => {
    const actual = checkWorkflow({
      ...createWorkflow({
        nodes: [
          ERROR_TRIGGER_NODE,
          { ...createHttpNode(), onError: 'continueErrorOutput' },
          REPORT_NODE,
        ],
      }),
      connections: { 'Call Convex': { main: [[], [{ node: 'Report failure' }]] } },
    });
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });

  test.each([
    [
      'a business workflow with a connected error output',
      [{ ...createHttpNode(), onError: 'continueErrorOutput' }, REPORT_NODE],
      [[], [{ node: 'Report failure' }]],
    ],
    [
      'an error output that leads nowhere',
      [ERROR_TRIGGER_NODE, { ...createHttpNode(), onError: 'continueErrorOutput' }, REPORT_NODE],
      [[{ node: 'Report failure' }], []],
    ],
    [
      'an error output that leads to a missing node',
      [ERROR_TRIGGER_NODE, { ...createHttpNode(), onError: 'continueErrorOutput' }],
      [[], [{ node: 'Renamed away' }]],
    ],
  ] as const)('given %s, should report it', (_label, nodes, main) => {
    const actual = checkWorkflow({
      ...createWorkflow({ nodes }),
      connections: { 'Call Convex': { main } },
    });
    const expected = SWALLOWED;

    expect(actual).toEqual(expected);
  });

  test('given inline credential data, should report it', () => {
    const actual = checkWorkflow(
      createWorkflow({
        nodes: [
          createHttpNode({ credentials: { httpHeaderAuth: { id: '1', name: 'x', value: 'y' } } }),
        ],
      }),
    );
    const expected = [
      'node "Call Convex" credentials.httpHeaderAuth: must only reference {id, name}',
    ];

    expect(actual).toEqual(expected);
  });

  test('given pinned data, no error workflow and no retry, should report all three', () => {
    const actual = checkWorkflow(
      createWorkflow({
        nodes: [createHttpNode({ retryOnFail: false })],
        pinData: { Webhook: [{ json: { email: 'a@example.com' } }] },
        errorWorkflow: '',
      }),
    );
    const expected = [
      'pinData must be empty (exports can carry real sample data)',
      'settings.errorWorkflow must be set so failed runs are visible',
      'node "Call Convex": HTTP Request must enable "Retry On Fail"',
    ];

    expect(actual).toEqual(expected);
  });

  test('given the error workflow itself, should not require an error workflow', () => {
    const actual = checkWorkflow({
      nodes: [{ name: 'On error', type: 'n8n-nodes-base.errorTrigger' }],
    });
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });
});

describe('checkWorkflowText', () => {
  test('given invalid JSON, should report it', () => {
    const actual = checkWorkflowText('{ nope');
    const expected = ['invalid JSON'];

    expect(actual).toEqual(expected);
  });

  test('given nodes that are not an array, should report the shape instead of crashing', () => {
    const actual = checkWorkflowText('{ "nodes": "oops" }');
    const expected = ['nodes must be an array of node objects'];

    expect(actual).toEqual(expected);
  });

  test('given credentials that are not an object, should report the shape', () => {
    const actual = checkWorkflowText('{ "nodes": [{ "name": "x", "credentials": "oops" }] }');
    const expected = ['nodes must be an array of node objects'];

    expect(actual).toEqual(expected);
  });

  test('given a string where a boolean flag belongs, should report the shape', () => {
    const actual = checkWorkflowText('{ "nodes": [{ "name": "x", "continueOnFail": "true" }] }');
    const expected = ['nodes must be an array of node objects'];

    expect(actual).toEqual(expected);
  });

  test('given a non-string errorWorkflow, should report the shape', () => {
    const actual = checkWorkflowText('{ "nodes": [], "settings": { "errorWorkflow": 5 } }');
    const expected = ['settings must be an object with a string errorWorkflow'];

    expect(actual).toEqual(expected);
  });
});
