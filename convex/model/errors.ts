import { ConvexError } from 'convex/values';

/** Stable codes for expected failures. Clients map them to messages; nothing else is sent. */
export const ERROR_CODES = [
  'UNAUTHENTICATED',
  'EMAIL_UNVERIFIED',
  'FORBIDDEN',
  'NOT_FOUND',
  'INVALID_INPUT',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export type AppErrorData = Readonly<{ code: ErrorCode }>;

/** An expected failure carrying only its code, so no internal detail reaches the client. */
export const appError = (code: ErrorCode): ConvexError<AppErrorData> => new ConvexError({ code });
