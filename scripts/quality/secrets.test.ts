import { describe, expect, test } from 'vitest';
import { ALLOW_MARKER, findSecrets, isHighEntropySecret } from './secrets.ts';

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
