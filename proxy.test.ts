import { NextRequest } from 'next/server';
import { describe, expect, test, vi } from 'vitest';
import { STATIC_IMAGE_EXTENSIONS } from './lib/security-headers.ts';
import { config, handleRequest, isProtectedPath, withContentSecurityPolicy } from './proxy.ts';

const NONCE_PATTERN = /'nonce-([A-Za-z0-9+/=]+)'/;

const runProxy = () => {
  const response = withContentSecurityPolicy(new NextRequest('https://lendloop.example/app'));
  const { headers } = response;
  return {
    responsePolicy: headers.get('content-security-policy') ?? '',
    // NextResponse.next forwards overridden request headers under this prefix.
    requestPolicy: headers.get('x-middleware-request-content-security-policy') ?? '',
    requestNonce: headers.get('x-middleware-request-x-nonce') ?? '',
  };
};

describe('withContentSecurityPolicy', () => {
  test('given a page request, should set the same nonce policy on the response and the forwarded request', () => {
    const { responsePolicy, requestPolicy, requestNonce } = runProxy();

    const actual = {
      samePolicy: requestPolicy === responsePolicy,
      nonceInPolicy: NONCE_PATTERN.exec(responsePolicy)?.[1],
    };
    const expected = { samePolicy: true, nonceInPolicy: requestNonce };

    expect(actual).toEqual(expected);
  });

  test('given two requests, should use a different nonce for each', () => {
    const actual = runProxy().requestNonce === runProxy().requestNonce;
    const expected = false;

    expect(actual).toEqual(expected);
  });
});

describe('config.matcher', () => {
  test('given the static image extensions, should skip exactly those that get the fallback policy', () => {
    const [matcher = ''] = config.matcher;

    const actual = /\(\?:([a-z|]+)\)\$/.exec(matcher)?.[1]?.split('|');
    const expected = [...STATIC_IMAGE_EXTENSIONS];

    expect(actual).toEqual(expected);
  });
});

describe('isProtectedPath', () => {
  test.each([
    ['/app', true],
    ['/app/tools', true],
    ['/', false],
    ['/sign-in', false],
    ['/apples', false],
    ['/application', false],
  ])('given %s, should return %s', (path, expected) => {
    const actual = isProtectedPath(path);

    expect(actual).toEqual(expected);
  });
});

describe('handleRequest', () => {
  test.each([
    ['/app', 1],
    ['/app/tools', 1],
    ['/', 0],
    ['/sign-in', 0],
  ])('given %s, should call auth.protect %s time(s) and set the CSP', async (path, calls) => {
    const protect = vi.fn(() => Promise.resolve());
    const auth = { protect } as unknown as Parameters<typeof handleRequest>[0];

    const response = await handleRequest(auth, new NextRequest(`https://lendloop.example${path}`));

    const actual = {
      calls: protect.mock.calls.length,
      hasPolicy: response.headers.has('content-security-policy'),
    };
    const expected = { calls, hasPolicy: true };

    expect(actual).toEqual(expected);
  });

  test('given a protected path and a signed-out visitor, should propagate the protect redirect', async () => {
    const redirect = new Error('NEXT_REDIRECT');
    const auth = {
      protect: () => Promise.reject(redirect),
    } as unknown as Parameters<typeof handleRequest>[0];

    const actual = handleRequest(auth, new NextRequest('https://lendloop.example/app'));

    await expect(actual).rejects.toBe(redirect);
  });
});
