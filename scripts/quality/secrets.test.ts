import { describe, expect, test } from 'vitest';
import {
  ALLOW_MARKER,
  SECRET_RULES,
  findSecretRules,
  findSecrets,
  hasHighEntropyLiteral,
  hasSecretText,
  isHighEntropySecret,
} from './secrets.ts';

// Fake credentials are assembled at runtime so this file never matches its own scanner.
const FAKE_CLERK_KEY = ['sk', 'live', 'a1B2c3D4e5F6g7H8i9J0k1L2m3'].join('_');
const FAKE_AWS_KEY = ['AKIA', 'ABCDEFGHIJKLMNOP'].join('');
const FAKE_RANDOM = 'f3Kd9Qp2Zx7Lm4Vb8Nc1Rt6Y';

describe('findSecrets', () => {
  test('given a Clerk secret key, should report its rule and line', () => {
    const actual = findSecrets(`const a = 1;\nconst key = '${FAKE_CLERK_KEY}';`);
    const expected = [{ rule: 'clerk-or-stripe-secret-key', line: 2 }];

    expect(actual).toEqual(expected);
  });

  test('given an AWS access key id, should report it', () => {
    const actual = findSecrets(`aws=${FAKE_AWS_KEY}`).map(({ rule }) => rule);
    const expected = ['aws-access-key'];

    expect(actual).toEqual(expected);
  });

  test('given a random value assigned to a *_SECRET variable, should report it', () => {
    const actual = findSecrets(`N8N_WEBHOOK_SECRET=${FAKE_RANDOM}`).map(({ rule }) => rule);
    const expected = ['high-entropy-assignment'];

    expect(actual).toEqual(expected);
  });

  test('given an empty placeholder in .env.example style, should report nothing', () => {
    const actual = findSecrets('N8N_WEBHOOK_SECRET=\nCLERK_SECRET_KEY=replace-me');
    const expected: readonly unknown[] = [];

    expect(actual).toEqual(expected);
  });

  test('given a header name constant, should report nothing', () => {
    const actual = findSecrets("const SIGNATURE_HEADER_TOKEN = 'X-LendLoop-Signature';");
    const expected: readonly unknown[] = [];

    expect(actual).toEqual(expected);
  });

  test('given a line marked as a reviewed false positive, should skip it', () => {
    const actual = findSecrets(`key = '${FAKE_CLERK_KEY}' // ${ALLOW_MARKER}`);
    const expected: readonly unknown[] = [];

    expect(actual).toEqual(expected);
  });
});

describe('isHighEntropySecret', () => {
  test('given a dictionary-like word, should be false', () => {
    const actual = isHighEntropySecret('passwordpasswordpassword1');
    const expected = false;

    expect(actual).toEqual(expected);
  });

  test('given a random mixed value, should be true', () => {
    const actual = isHighEntropySecret(FAKE_RANDOM);
    const expected = true;

    expect(actual).toEqual(expected);
  });
});

// One positive and one near-miss per named rule; every value is assembled at runtime.
const RANDOM_40 = 'Zx7Lm4Vb8Nc1Rt6Yf3Kd9Qp2Wa5Se0Dr7Ft4Gy1';
const RULE_CASES: readonly (readonly [rule: string, hit: string, nearMiss: string])[] = [
  [
    'private-key',
    ['-----BEGIN', 'RSA PRIVATE KEY-----'].join(' '),
    ['-----BEGIN', 'PUBLIC KEY-----'].join(' '),
  ],
  ['aws-access-key', ['AKIA', 'ABCDEFGHIJKLMNOP'].join(''), ['AKIA', 'abc'].join('')],
  [
    'clerk-or-stripe-secret-key',
    ['sk', 'test', RANDOM_40].join('_'),
    ['pk', 'test', RANDOM_40].join('_'),
  ],
  ['webhook-signing-secret', ['whsec', RANDOM_40].join('_'), ['whsec', 'short'].join('_')],
  ['slack-token', ['xoxb', '1234567890', 'abcdefghij'].join('-'), ['xoxz', '1234567890'].join('-')],
  [
    'slack-webhook',
    ['https://hooks.slack.com', 'services', 'T000', 'B000', 'XXXX'].join('/'),
    'https://hooks.slack.com/',
  ],
  [
    'discord-webhook',
    ['https://discord.com/api/webhooks', '123456', 'abc-DEF_123'].join('/'),
    'https://discord.com/api/channels/123456',
  ],
  ['github-token', ['ghp', RANDOM_40].join('_'), ['ghx', RANDOM_40].join('_')],
  ['convex-deploy-key', ['prod:happy-otter-123', RANDOM_40].join('|'), 'prod:happy-otter-123'],
  [
    'jwt',
    ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTYifQ', 'abcdefghijklmnop'].join('.'),
    'eyJhbGciOiJIUzI1NiJ9',
  ],
];

describe('SECRET_RULES', () => {
  test('given the rule table, should have a test case for every rule', () => {
    const actual = RULE_CASES.map(([rule]) => rule).toSorted();
    const expected = SECRET_RULES.map(({ id }) => id).toSorted();

    expect(actual).toEqual(expected);
  });

  test.each(RULE_CASES)('given a %s value, should report that rule', (rule, hit) => {
    const actual = findSecretRules(`value = ${hit}`).includes(rule);
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test.each(RULE_CASES)(
    'given a near-miss for %s, should not report it',
    (rule, _hit, nearMiss) => {
      const actual = findSecretRules(`value = ${nearMiss}`).includes(rule);
      const expected = false;

      expect(actual).toEqual(expected);
    },
  );

  test('given preview and project Convex deploy keys, should report both', () => {
    const actual = [
      ['preview:my-team:lendloop', RANDOM_40].join('|'),
      ['project:my-team:lendloop', RANDOM_40].join('|'),
    ].map((key) => findSecretRules(key).includes('convex-deploy-key'));
    const expected = [true, true];

    expect(actual).toEqual(expected);
  });
});

describe('findSecretRules assignments', () => {
  test('given secrets in a template literal and under key-like names, should report each', () => {
    const actual = [
      `const WEBHOOK_SECRET = \`${FAKE_RANDOM}\`;`,
      `"encryptionKey": "${FAKE_RANDOM}"`,
      `CONVEX_DEPLOY_KEY=${FAKE_RANDOM}`,
    ].map((line) => findSecretRules(line).includes('high-entropy-assignment'));
    const expected = [true, true, true];

    expect(actual).toEqual(expected);
  });
});

describe('hasHighEntropyLiteral', () => {
  test('given code with a hard-coded HMAC key, should be true', () => {
    const actual = hasHighEntropyLiteral(
      `const k = '${RANDOM_40}'; crypto.createHmac('sha256', k);`,
    );
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given code reading the key from a credential, should be false', () => {
    const actual = hasHighEntropyLiteral("const k = $credentials.secret; createHmac('sha256', k);");
    const expected = false;

    expect(actual).toEqual(expected);
  });
});

describe('hasSecretText', () => {
  test('given a URL whose only digits are in the host, should be false', () => {
    const actual = hasSecretText('https://happy-otter-123.convex.site/api/overdue');
    const expected = false;

    expect(actual).toEqual(expected);
  });

  test('given a random value in a URL query, should be true', () => {
    const actual = hasSecretText(`https://example.com/hook?sig=${FAKE_RANDOM}`);
    const expected = true;

    expect(actual).toEqual(expected);
  });
});
