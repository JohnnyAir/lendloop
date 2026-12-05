/**
 * The checks every signed n8n endpoint runs before it acts on a request: no query string, a
 * bounded body, a valid signature over the raw bytes, then JSON. Rejections carry a generic body
 * and are logged by reason code only, never with the body, the headers or the secret.
 */
import { readSecret } from '../env.ts';
import {
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  verifyRequest,
  type VerifyFailure,
} from '../model/signing.ts';
import { MAX_BODY_BYTES } from '../model/webhooks.ts';

const ERROR_BODIES = {
  400: 'invalid_request',
  401: 'unauthorized',
  404: 'not_found',
  409: 'conflict',
  413: 'too_large',
  429: 'rate_limited',
  500: 'server_error',
} as const;

type ErrorStatus = keyof typeof ERROR_BODIES;

/** A JSON response with `no-store`, so nothing between n8n and Convex caches it. */
export const jsonResponse = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

/** A generic error response that says what kind of failure, and nothing more. */
export const errorResponse = (status: ErrorStatus): Response =>
  jsonResponse(status, { error: ERROR_BODIES[status] });

type Rejection = 'query_string' | 'too_large' | 'config_missing' | VerifyFailure | 'invalid_json';

const REJECTION_STATUS: Readonly<Record<Rejection, ErrorStatus>> = {
  query_string: 400,
  too_large: 413,
  config_missing: 500,
  missing_header: 401,
  malformed_timestamp: 401,
  stale_timestamp: 401,
  malformed_signature: 401,
  mismatch: 401,
  invalid_json: 400,
};

type SignedBody =
  Readonly<{ ok: true; body: unknown }> | Readonly<{ ok: false; response: Response }>;

const reject = (path: string, reason: Rejection): SignedBody => {
  console.warn('Rejected n8n request', { path, reason });
  return { ok: false, response: errorResponse(REJECTION_STATUS[reason]) };
};

const readWebhookSecret = (): string | null => {
  try {
    return readSecret('CONVEX_WEBHOOK_SECRET');
  } catch (error) {
    // The message names the variable, never its value.
    console.error('n8n endpoints are not configured:', String(error));
    return null;
  }
};

const decodeJson = (bytes: Uint8Array): Readonly<{ ok: true; value: unknown }> | 'invalid_json' => {
  try {
    // `fatal` rejects invalid UTF-8 rather than replacing it.
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return 'invalid_json';
  }
};

/**
 * The body's bytes, or null once more than `limit` arrive. Reads the stream itself, so a body
 * with no or a false Content-Length is never held in memory past the limit.
 */
const readBounded = async (
  body: ReadableStream<Uint8Array> | null,
  limit: number,
): Promise<Uint8Array | null> => {
  if (body === null) return new Uint8Array();
  const reader = body.getReader();
  const readFrom = async (
    chunks: readonly Uint8Array[],
    size: number,
  ): Promise<Uint8Array | null> => {
    const { done, value } = await reader.read();
    if (done) return new Uint8Array(chunks.flatMap((chunk) => [...chunk]));
    if (size + value.length > limit) {
      await reader.cancel();
      return null;
    }
    return readFrom([...chunks, value], size + value.length);
  };
  return readFrom([], 0);
};

/**
 * The request's JSON body once its signature over the exact bytes received is valid at `now`.
 * The body is neither decoded nor parsed before then.
 */
export const readSignedBody = async (request: Request, now: number): Promise<SignedBody> => {
  const url = new URL(request.url);
  const path = url.pathname;
  // Every input is in the signed body, so a query string, even an empty one, is never legitimate.
  if (request.url.includes('?')) return reject(path, 'query_string');
  const declaredLength = Number(request.headers.get('Content-Length') ?? '0');
  // NaN (a malformed header) fails `<=`, so it is treated as too large.
  if (!(declaredLength <= MAX_BODY_BYTES)) return reject(path, 'too_large');
  const bytes = await readBounded(request.body, MAX_BODY_BYTES);
  if (bytes === null) return reject(path, 'too_large');
  const secret = readWebhookSecret();
  if (secret === null) return reject(path, 'config_missing');
  const verified = await verifyRequest({
    secret,
    now,
    headers: {
      timestamp: request.headers.get(TIMESTAMP_HEADER),
      signature: request.headers.get(SIGNATURE_HEADER),
    },
    method: request.method,
    path,
    body: bytes,
  });
  if (!verified.ok) return reject(path, verified.reason);
  const decoded = decodeJson(bytes);
  return typeof decoded === 'string' ? reject(path, decoded) : { ok: true, body: decoded.value };
};
