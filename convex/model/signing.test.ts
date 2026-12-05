import { createHmac } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { signRequest, verifyRequest, type SignedRequest } from './signing.ts';
import SHARED from './signing.vectors.json' with { type: 'json' };

const SECRET = 'a'.repeat(64);
const OTHER_SECRET = 'b'.repeat(64);
const NOW = 1_800_000_000_000;
const NOW_SECONDS = '1800000000';

const REQUEST: SignedRequest = {
  method: 'POST',
  path: '/n8n/deliveries/claim',
  body: '{"kind":"request_notification","eventKey":"notify:abc:approved"}',
};

/** An independent HMAC, built with node:crypto, so a bug in signing.ts cannot hide here. */
const referenceSignature = ({
  secret,
  timestamp,
  method,
  path,
  body,
}: Readonly<{ secret: string; timestamp: string; method: string; path: string; body: string }>) =>
  `v1=${createHmac('sha256', secret).update(`v1.${timestamp}.${method}.${path}.${body}`, 'utf8').digest('hex')}`;

const BODY = String(REQUEST.body);
const VALID_SIGNATURE = referenceSignature({
  secret: SECRET,
  timestamp: NOW_SECONDS,
  ...REQUEST,
  body: BODY,
});

type VerifyOverrides = Readonly<{
  secret?: string;
  now?: number;
  timestamp?: string | null;
  signature?: string | null;
  request?: SignedRequest;
}>;

const verify = ({
  secret = SECRET,
  now = NOW,
  timestamp = NOW_SECONDS,
  signature = VALID_SIGNATURE,
  request = REQUEST,
}: VerifyOverrides = {}) =>
  verifyRequest({ secret, now, headers: { timestamp, signature }, ...request });

describe('signRequest', () => {
  test('given a request, should sign it with the timestamp in whole seconds', async () => {
    const actual = await signRequest({ secret: SECRET, now: NOW + 999, ...REQUEST });
    const expected = { timestamp: NOW_SECONDS, signature: VALID_SIGNATURE };

    expect(actual).toEqual(expected);
  });

  test('given a lower-case method, should sign it upper case', async () => {
    const actual = await signRequest({ secret: SECRET, now: NOW, ...REQUEST, method: 'post' });
    const expected = await signRequest({ secret: SECRET, now: NOW, ...REQUEST });

    expect(actual).toEqual(expected);
  });
});

describe('the shared test vectors', () => {
  test.each(SHARED.vectors)(
    'given the vector "$name", should match an independent HMAC',
    ({ timestamp, method, path, body, signature }) => {
      const actual = signature;
      const expected = referenceSignature({ secret: SHARED.secret, timestamp, method, path, body });

      expect(actual).toEqual(expected);
    },
  );

  test.each(SHARED.vectors)(
    'given the vector "$name", should sign to the same value',
    async ({ timestamp, method, path, body, signature }) => {
      const actual = await signRequest({
        secret: SHARED.secret,
        now: Number(timestamp) * 1000,
        method,
        path,
        body,
      });
      const expected = { timestamp, signature };

      expect(actual).toEqual(expected);
    },
  );

  test.each(SHARED.vectors)(
    'given the vector "$name" as raw bytes, should verify',
    async ({ timestamp, method, path, body, signature }) => {
      const actual = await verifyRequest({
        secret: SHARED.secret,
        now: Number(timestamp) * 1000,
        headers: { timestamp, signature },
        method,
        path,
        body: new TextEncoder().encode(body),
      });
      const expected = { ok: true };

      expect(actual).toEqual(expected);
    },
  );
});

describe('verifyRequest', () => {
  test('given a valid signature, should accept it', async () => {
    const actual = await verify();
    const expected = { ok: true };

    expect(actual).toEqual(expected);
  });

  test('given a signature made by signRequest, should accept it', async () => {
    const headers = await signRequest({ secret: SECRET, now: NOW, ...REQUEST });

    const actual = await verifyRequest({ secret: SECRET, now: NOW, headers, ...REQUEST });
    const expected = { ok: true };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['a wrong secret', { secret: OTHER_SECRET }, 'mismatch'],
    ['a tampered body', { request: { ...REQUEST, body: `${BODY} ` } }, 'mismatch'],
    ['another method', { request: { ...REQUEST, method: 'PUT' } }, 'mismatch'],
    ['another path', { request: { ...REQUEST, path: '/n8n/deliveries/complete' } }, 'mismatch'],
    [
      'a trailing slash on the path',
      { request: { ...REQUEST, path: '/n8n/deliveries/claim/' } },
      'mismatch',
    ],
    ['a missing timestamp header', { timestamp: null }, 'missing_header'],
    ['a missing signature header', { signature: null }, 'missing_header'],
    ['a timestamp in milliseconds', { timestamp: String(NOW), now: NOW }, 'stale_timestamp'],
    ['a decimal timestamp', { timestamp: `${NOW_SECONDS}.0` }, 'malformed_timestamp'],
    ['a signed timestamp', { timestamp: `+${NOW_SECONDS}` }, 'malformed_timestamp'],
    ['a timestamp with a leading zero', { timestamp: `0${NOW_SECONDS}` }, 'malformed_timestamp'],
    ['a timestamp with whitespace', { timestamp: ` ${NOW_SECONDS}` }, 'malformed_timestamp'],
    ['an empty timestamp', { timestamp: '' }, 'malformed_timestamp'],
    ['a timestamp 301 seconds old', { now: NOW + 301_000 }, 'stale_timestamp'],
    ['a timestamp 301 seconds ahead', { now: NOW - 301_000 }, 'stale_timestamp'],
    ['a signature without its version', { signature: 'a'.repeat(64) }, 'malformed_signature'],
    ['an upper-case hex signature', { signature: `v1=${'A'.repeat(64)}` }, 'malformed_signature'],
    ['a short signature', { signature: `v1=${'a'.repeat(63)}` }, 'malformed_signature'],
    ['an empty signature', { signature: '' }, 'malformed_signature'],
  ] as const)('given %s, should reject it', async (_label, overrides, reason) => {
    const actual = await verify(overrides);
    const expected = { ok: false, reason };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['300 seconds old', NOW + 300_000],
    ['300 seconds ahead', NOW - 300_000],
  ])('given a timestamp %s, should accept it', async (_label, now) => {
    const actual = await verify({ now });
    const expected = { ok: true };

    expect(actual).toEqual(expected);
  });
});
