import { NextRequest } from 'next/server';
import { describe, expect, test } from 'vitest';
import { proxy } from './proxy.ts';

const NONCE_PATTERN = /'nonce-([A-Za-z0-9+/=]+)'/;

const runProxy = () => {
  const response = proxy(new NextRequest('https://lendloop.example/app'));
  const { headers } = response;
  return {
    responsePolicy: headers.get('content-security-policy') ?? '',
    // NextResponse.next forwards overridden request headers under this prefix.
    requestPolicy: headers.get('x-middleware-request-content-security-policy') ?? '',
    requestNonce: headers.get('x-middleware-request-x-nonce') ?? '',
  };
};

describe('proxy', () => {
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
