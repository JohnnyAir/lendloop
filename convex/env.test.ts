import { describe, expect, test } from 'vitest';
import { isSeedEnabled, MIN_SECRET_LENGTH, readEnv, readSecret, readWebhookUrl } from './env.ts';

// Recognisable placeholder values: never real secrets.
const SECRET_VALUE = 'x'.repeat(MIN_SECRET_LENGTH);
const SHORT_VALUE = 'x'.repeat(MIN_SECRET_LENGTH - 1);

// Each expected error message below is an exact literal with no value in it, so a message
// that leaked the value could not match.

describe('readEnv', () => {
  test('given a set variable, should return it trimmed', () => {
    const actual = readEnv('CLERK_JWT_ISSUER_DOMAIN', {
      CLERK_JWT_ISSUER_DOMAIN: '  https://clerk.example.dev  ',
    });
    const expected = 'https://clerk.example.dev';

    expect(actual).toEqual(expected);
  });

  test.each([
    ['missing', {}],
    ['blank', { CLERK_JWT_ISSUER_DOMAIN: '   ' }],
  ])('given a %s variable, should throw an error that names it', (_label, source) => {
    const actual = () => readEnv('CLERK_JWT_ISSUER_DOMAIN', source);
    const expected = new Error('Environment variable CLERK_JWT_ISSUER_DOMAIN is not set.');

    expect(actual).toThrow(expected);
  });
});

describe('readSecret', () => {
  test('given a long enough secret, should return it', () => {
    const actual = readSecret('N8N_WEBHOOK_SECRET', { N8N_WEBHOOK_SECRET: SECRET_VALUE });
    const expected = SECRET_VALUE;

    expect(actual).toEqual(expected);
  });

  test('given a secret one character short, should throw without including the value', () => {
    const actual = () =>
      readSecret('CONVEX_WEBHOOK_SECRET', { CONVEX_WEBHOOK_SECRET: SHORT_VALUE });
    const expected = new Error(
      'Environment variable CONVEX_WEBHOOK_SECRET must be at least 64 characters.',
    );

    expect(actual).toThrow(expected);
  });

  test('given a missing secret, should throw an error that names it', () => {
    const actual = () => readSecret('N8N_WEBHOOK_SECRET', {});
    const expected = new Error('Environment variable N8N_WEBHOOK_SECRET is not set.');

    expect(actual).toThrow(expected);
  });
});

describe('readWebhookUrl', () => {
  test.each([
    'https://n8n.example.com/webhook/request-notification',
    'https://[2001:db8::1]/webhook/request-notification',
    'http://n8n:5678/webhook/request-notification',
    'http://localhost:5678/webhook/request-notification',
    'http://127.0.0.1:5678/webhook/request-notification',
    'http://[::1]:5678/webhook/request-notification',
  ])('given %s, should accept it', (value) => {
    const actual = readWebhookUrl({ N8N_REQUEST_WEBHOOK_URL: value }).href;
    const expected = value;

    expect(actual).toEqual(expected);
  });

  test.each([
    [
      'plain http to a public host',
      'http://n8n.example.com/x',
      'must use https outside local development',
    ],
    [
      'plain http to a public IPv6 address',
      'http://[2001:db8::1]:5678/x',
      'must use https outside local development',
    ],
    ['another scheme', 'ftp://n8n.example.com/x', 'must use https outside local development'],
    ['embedded credentials', 'https://user:pass@n8n.example.com/x', 'must not contain credentials'],
    ['not a URL', 'n8n webhook', 'is not a valid URL'],
  ])('given %s, should throw without including the value', (_label, value, problem) => {
    const actual = () => readWebhookUrl({ N8N_REQUEST_WEBHOOK_URL: value });
    const expected = new Error(`Environment variable N8N_REQUEST_WEBHOOK_URL ${problem}.`);

    expect(actual).toThrow(expected);
  });
});

describe('isSeedEnabled', () => {
  test.each([
    [undefined, false],
    ['', false],
    ['false', false],
    ['TRUE', false],
    ['1', false],
    ['yes', false],
    ['true', true],
    [' true ', true],
  ])('given LENDLOOP_SEED_ENABLED=%j, should return %s', (value, expected) => {
    const actual = isSeedEnabled(value === undefined ? {} : { LENDLOOP_SEED_ENABLED: value });

    expect(actual).toEqual(expected);
  });
});
