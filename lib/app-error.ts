import { toErrorCode, type ErrorCode } from '@/convex/model/errors';

const MESSAGES: Readonly<Record<ErrorCode | 'UNKNOWN', string>> = {
  UNAUTHENTICATED: 'Your session has ended. Please sign in again.',
  EMAIL_UNVERIFIED: 'Please verify your email address with your account provider, then try again.',
  FORBIDDEN: 'You do not have permission to do that.',
  NOT_FOUND: 'That item no longer exists.',
  INVALID_INPUT: 'Some details are not valid. Please check them and try again.',
  CONFLICT: 'That conflicts with something that changed. Please refresh and try again.',
  RATE_LIMITED: 'You are doing that too often. Please wait a while and try again.',
  LOAN_ACTIVE: 'This tool is out on loan. Mark it returned before removing it.',
  UNKNOWN: 'Something went wrong. Please try again.',
};

/** A friendly message for a failure. Internal codes and server text are never shown. */
export const toErrorMessage = (error: unknown): string => MESSAGES[toErrorCode(error)];
