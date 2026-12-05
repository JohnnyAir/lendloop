import { ConvexError } from 'convex/values';
import { ERROR_CODES, type ErrorCode } from '@/convex/model/errors';

const KNOWN_CODES: ReadonlySet<string> = new Set(ERROR_CODES);

const isErrorCode = (value: unknown): value is ErrorCode =>
  typeof value === 'string' && KNOWN_CODES.has(value);

/** The stable code of an expected Convex failure, or `UNKNOWN` for anything else. */
export const toErrorCode = (error: unknown): ErrorCode | 'UNKNOWN' => {
  if (!(error instanceof ConvexError)) return 'UNKNOWN';
  const data: unknown = error.data;
  const code = typeof data === 'object' && data !== null && 'code' in data ? data.code : undefined;
  return isErrorCode(code) ? code : 'UNKNOWN';
};

const MESSAGES: Readonly<Record<ErrorCode | 'UNKNOWN', string>> = {
  UNAUTHENTICATED: 'Your session has ended. Please sign in again.',
  EMAIL_UNVERIFIED: 'Please verify your email address with your account provider, then try again.',
  FORBIDDEN: 'You do not have permission to do that.',
  NOT_FOUND: 'That item no longer exists.',
  INVALID_INPUT: 'Some details are not valid. Please check them and try again.',
  UNKNOWN: 'Something went wrong. Please try again.',
};

/** A friendly message for a failure. Internal codes and server text are never shown. */
export const toErrorMessage = (error: unknown): string => MESSAGES[toErrorCode(error)];
