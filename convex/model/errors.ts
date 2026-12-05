import { ConvexError } from 'convex/values';

/** Stable codes for expected failures. Clients map them to messages; nothing else is sent. */
export const ERROR_CODES = [
  'UNAUTHENTICATED',
  'EMAIL_UNVERIFIED',
  'FORBIDDEN',
  'NOT_FOUND',
  'INVALID_INPUT',
  'CONFLICT',
  'RATE_LIMITED',
  'LOAN_ACTIVE',
  'EXPIRED',
  'UNAVAILABLE',
  'REQUEST_LIMIT',
  'DUPLICATE_REQUEST',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export type AppErrorData = Readonly<{ code: ErrorCode }>;

/** An expected failure carrying only its code, so no internal detail reaches the client. */
export const appError = (code: ErrorCode): ConvexError<AppErrorData> => new ConvexError({ code });

const KNOWN_CODES: ReadonlySet<string> = new Set(ERROR_CODES);

const isErrorCode = (value: unknown): value is ErrorCode =>
  typeof value === 'string' && KNOWN_CODES.has(value);

/** The stable code of an expected failure, or `UNKNOWN` for anything else. */
export const toErrorCode = (error: unknown): ErrorCode | 'UNKNOWN' => {
  if (!(error instanceof ConvexError)) return 'UNKNOWN';
  const data: unknown = error.data;
  const code = typeof data === 'object' && data !== null && 'code' in data ? data.code : undefined;
  return isErrorCode(code) ? code : 'UNKNOWN';
};
