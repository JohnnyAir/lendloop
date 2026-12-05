import { describe, expect, test } from 'vitest';
import type { CspInput } from './security-headers.ts';
import {
  buildContentSecurityPolicy,
  toClerkFrontendApiOrigin,
  createNonce,
  buildStaticSecurityHeaders,
  FALLBACK_CONTENT_SECURITY_POLICY,
  toEnvironment,
  toHttpOrigin,
} from './security-headers.ts';

// The shape Clerk issues (`pk_<env>_` + base64 of `<host>$`), built here so it is not a real key.
const ENCODED_HOST = Buffer.from('clerk.example.accounts.dev$').toString('base64');
const PUBLISHABLE_KEY = `pk_test_${ENCODED_HOST}`;

const createInput = ({
  nonce = 'bm9uY2U=',
  environment = 'production',
  convexUrl = 'https://happy-otter-123.convex.cloud',
  clerkPublishableKey = PUBLISHABLE_KEY,
}: Partial<CspInput> = {}): CspInput => ({ nonce, environment, convexUrl, clerkPublishableKey });

const directivesOf = (policy: string): ReadonlyMap<string, string> =>
  new Map(
    policy
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part !== '')
      .map((part) => {
        const [name = '', ...sources] = part.split(' ');
        return [name, sources.join(' ')] as const;
      }),
  );

describe('buildContentSecurityPolicy', () => {
  test('given a production request, should allow scripts only by nonce, Clerk and Turnstile', () => {
    const actual = directivesOf(buildContentSecurityPolicy(createInput())).get('script-src');
    const expected =
      "'self' 'nonce-bm9uY2U=' 'strict-dynamic' https://clerk.example.accounts.dev https://challenges.cloudflare.com";

    expect(actual).toEqual(expected);
  });

  test('given production, should not allow eval', () => {
    const actual = buildContentSecurityPolicy(createInput()).includes("'unsafe-eval'");
    const expected = false;

    expect(actual).toEqual(expected);
  });

  test('given development, should allow eval for React error stacks and skip the HTTPS upgrade', () => {
    const directives = directivesOf(
      buildContentSecurityPolicy(createInput({ environment: 'development' })),
    );

    const actual = {
      hasEval: directives.get('script-src')?.includes("'unsafe-eval'"),
      hasUpgrade: directives.has('upgrade-insecure-requests'),
    };
    const expected = { hasEval: true, hasUpgrade: false };

    expect(actual).toEqual(expected);
  });

  test('given a Convex URL, should allow its HTTPS and WebSocket origins and Clerk', () => {
    const actual = directivesOf(buildContentSecurityPolicy(createInput())).get('connect-src');
    const expected =
      "'self' https://happy-otter-123.convex.cloud wss://happy-otter-123.convex.cloud https://clerk.example.accounts.dev";

    expect(actual).toEqual(expected);
  });

  test('given a local Convex URL with a path, should allow only its origin over ws', () => {
    const actual = directivesOf(
      buildContentSecurityPolicy(createInput({ convexUrl: 'http://127.0.0.1:3210/api' })),
    ).get('connect-src');
    const expected =
      "'self' http://127.0.0.1:3210 ws://127.0.0.1:3210 https://clerk.example.accounts.dev";

    expect(actual).toEqual(expected);
  });

  test('given no Convex URL or Clerk key, should fall back to self only', () => {
    const directives = directivesOf(
      buildContentSecurityPolicy({
        ...createInput(),
        convexUrl: undefined,
        clerkPublishableKey: undefined,
      }),
    );

    const actual = [directives.get('connect-src'), directives.get('script-src')];
    const expected = [
      "'self'",
      "'self' 'nonce-bm9uY2U=' 'strict-dynamic' https://challenges.cloudflare.com",
    ];

    expect(actual).toEqual(expected);
  });

  test('given production, should forbid framing, plugins and foreign base URIs and form targets', () => {
    const directives = directivesOf(buildContentSecurityPolicy(createInput()));

    const actual = {
      frameAncestors: directives.get('frame-ancestors'),
      objectSrc: directives.get('object-src'),
      baseUri: directives.get('base-uri'),
      formAction: directives.get('form-action'),
      defaultSrc: directives.get('default-src'),
      upgrade: directives.has('upgrade-insecure-requests'),
    };
    const expected = {
      frameAncestors: "'none'",
      objectSrc: "'none'",
      baseUri: "'self'",
      formAction: "'self'",
      defaultSrc: "'self'",
      upgrade: true,
    };

    expect(actual).toEqual(expected);
  });
});

describe('toClerkFrontendApiOrigin', () => {
  test('given a well-formed publishable key, should return the encoded HTTPS origin', () => {
    const actual = toClerkFrontendApiOrigin(PUBLISHABLE_KEY);
    const expected = 'https://clerk.example.accounts.dev';

    expect(actual).toEqual(expected);
  });

  test.each([
    ['a missing key', undefined],
    ['a secret key prefix', `sk_test_${ENCODED_HOST}`],
    [
      'a payload without the trailing $',
      `pk_test_${Buffer.from('clerk.example.dev').toString('base64')}`,
    ],
    [
      'a payload that injects another directive',
      `pk_test_${Buffer.from('evil.dev; script-src *$').toString('base64')}`,
    ],
  ])('given %s, should return null', (_label, key) => {
    const actual = toClerkFrontendApiOrigin(key);
    const expected = null;

    expect(actual).toEqual(expected);
  });
});

describe('toHttpOrigin', () => {
  test.each([
    ['https://a.convex.cloud/x', 'https://a.convex.cloud'],
    ['ftp://files.example.com', null],
    ['not a url', null],
    [undefined, null],
  ])('given %s, should return %s', (value, expected) => {
    const actual = toHttpOrigin(value);

    expect(actual).toEqual(expected);
  });
});

describe('createNonce', () => {
  test('given two calls, should return different base64 values of 16 random bytes', () => {
    const first = createNonce();
    const second = createNonce();

    const actual = {
      differs: first !== second,
      length: Buffer.from(first, 'base64').length,
    };
    const expected = { differs: true, length: 16 };

    expect(actual).toEqual(expected);
  });
});

describe('buildStaticSecurityHeaders', () => {
  const COMMON = [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'X-Frame-Options', value: 'DENY' },
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
    },
  ];

  test('given production, should send the common headers and HSTS', () => {
    const actual = buildStaticSecurityHeaders({ environment: 'production' });
    const expected = [
      ...COMMON,
      { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
    ];

    expect(actual).toEqual(expected);
  });

  test('given development, should send the common headers without HSTS', () => {
    const actual = buildStaticSecurityHeaders({ environment: 'development' });
    const expected = COMMON;

    expect(actual).toEqual(expected);
  });
});

describe('toEnvironment', () => {
  test.each([
    ['development', 'development'],
    ['production', 'production'],
    ['test', 'production'],
    [undefined, 'production'],
  ] as const)('given NODE_ENV %s, should return %s', (nodeEnv, expected) => {
    const actual = toEnvironment(nodeEnv);

    expect(actual).toEqual(expected);
  });
});

describe('FALLBACK_CONTENT_SECURITY_POLICY', () => {
  test('given a directly opened image, should deny every source but images and sandbox it', () => {
    const directives = directivesOf(FALLBACK_CONTENT_SECURITY_POLICY);

    const actual = {
      defaultSrc: directives.get('default-src'),
      hasScriptSrc: directives.has('script-src'),
      sandboxed: directives.has('sandbox'),
      frameAncestors: directives.get('frame-ancestors'),
    };
    const expected = {
      defaultSrc: "'none'",
      hasScriptSrc: false,
      sandboxed: true,
      frameAncestors: "'none'",
    };

    expect(actual).toEqual(expected);
  });
});
