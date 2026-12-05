/**
 * HMAC-SHA256 request signing shared by both directions of the n8n integration. The signature
 * covers `v1.<timestamp>.<METHOD>.<path>.<raw body>`, so a signature captured for one endpoint
 * or method cannot be replayed against another. Web Crypto only, so it runs in Convex's
 * default runtime and in Node.
 */

export const TIMESTAMP_HEADER = 'X-LendLoop-Timestamp';
export const SIGNATURE_HEADER = 'X-LendLoop-Signature';

/** How far a signed timestamp may be from the receiver's clock, either way. */
export const REPLAY_WINDOW_SECONDS = 5 * 60;

const VERSION = 'v1';
const SIGNATURE_SHAPE = /^v1=([0-9a-f]{64})$/u;
const TIMESTAMP_SHAPE = /^(0|[1-9]\d{0,15})$/u;

const encoder = new TextEncoder();

/** What a signature covers. `body` is the exact bytes on the wire. */
export type SignedRequest = Readonly<{
  method: string;
  path: string;
  body: string | Uint8Array;
}>;

/** The two headers that carry a signature. */
export type SignatureHeaders = Readonly<{ timestamp: string; signature: string }>;

export type VerifyFailure =
  'missing_header' | 'malformed_timestamp' | 'stale_timestamp' | 'malformed_signature' | 'mismatch';

export type VerifyResult = Readonly<{ ok: true }> | Readonly<{ ok: false; reason: VerifyFailure }>;

const toBytes = (body: string | Uint8Array): Uint8Array =>
  typeof body === 'string' ? encoder.encode(body) : body;

/** The exact bytes the HMAC covers. */
export const signingInput = ({
  timestamp,
  method,
  path,
  body,
}: SignedRequest & Readonly<{ timestamp: string }>): Uint8Array<ArrayBuffer> => {
  const prefix = encoder.encode(`${VERSION}.${timestamp}.${method.toUpperCase()}.${path}.`);
  return new Uint8Array([...prefix, ...toBytes(body)]);
};

const importKey = (secret: string, usage: 'sign' | 'verify'): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    usage,
  ]);

const toHex = (buffer: ArrayBuffer): string =>
  Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');

const fromHex = (hex: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(hex.match(/../gu) ?? [], (pair) => Number.parseInt(pair, 16));

/** Signs a request at `now` (ms) and returns the header values to send with it. */
export const signRequest = async ({
  secret,
  now,
  ...request
}: SignedRequest & Readonly<{ secret: string; now: number }>): Promise<SignatureHeaders> => {
  const timestamp = String(Math.floor(now / 1000));
  const key = await importKey(secret, 'sign');
  const digest = await crypto.subtle.sign('HMAC', key, signingInput({ timestamp, ...request }));
  return { timestamp, signature: `${VERSION}=${toHex(digest)}` };
};

/**
 * Checks a request's signature over its raw body before anything parses it. Rejects a missing
 * header, a timestamp that is not a strict integer or is outside the replay window, and a
 * malformed or wrong signature.
 */
export const verifyRequest = async ({
  secret,
  now,
  headers,
  ...request
}: SignedRequest &
  Readonly<{
    secret: string;
    now: number;
    headers: Readonly<{ timestamp: string | null; signature: string | null }>;
  }>): Promise<VerifyResult> => {
  const { timestamp, signature } = headers;
  if (timestamp === null || signature === null) return { ok: false, reason: 'missing_header' };
  if (!TIMESTAMP_SHAPE.test(timestamp)) return { ok: false, reason: 'malformed_timestamp' };
  if (Math.abs(now / 1000 - Number(timestamp)) > REPLAY_WINDOW_SECONDS) {
    return { ok: false, reason: 'stale_timestamp' };
  }
  const match = SIGNATURE_SHAPE.exec(signature);
  const hex = match?.[1];
  if (hex === undefined) return { ok: false, reason: 'malformed_signature' };
  const key = await importKey(secret, 'verify');
  // subtle.verify compares inside the platform in constant time; comparing hex strings with
  // === would leak how many leading characters matched.
  const valid = await crypto.subtle.verify(
    'HMAC',
    key,
    fromHex(hex),
    signingInput({ timestamp, ...request }),
  );
  return valid ? { ok: true } : { ok: false, reason: 'mismatch' };
};
