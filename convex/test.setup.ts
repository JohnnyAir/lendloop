/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { toErrorCode, type ErrorCode } from './model/errors.ts';
import schema from './schema.ts';

// Every module under convex/, loaded lazily; convex-test resolves functions from these paths.
export const modules = import.meta.glob('./**/*.*s');

/** A fresh in-memory Convex backend for one test. */
export const createTest = () => convexTest(schema, modules);

/** `allowed` when the call succeeds, otherwise its error code (`UNKNOWN` if not an app error). */
export const outcomeOf = async (
  call: Promise<unknown>,
): Promise<'allowed' | ErrorCode | 'UNKNOWN'> => {
  try {
    await call;
    return 'allowed';
  } catch (error) {
    return toErrorCode(error);
  }
};

type IdentityOverrides = Readonly<{
  subject?: string;
  givenName?: string | undefined;
  email?: string | undefined;
  emailVerified?: boolean | undefined;
}>;

/**
 * Identity claims as Clerk's "convex" JWT template issues them. An override set to
 * `undefined` removes that claim.
 */
export const createIdentity = (overrides: IdentityOverrides = {}) => {
  const claims = {
    subject: 'user_alice',
    givenName: 'Alice',
    email: 'alice@example.com',
    emailVerified: true,
    ...overrides,
  };
  return {
    ...claims,
    issuer: 'https://clerk.example.dev',
    tokenIdentifier: `https://clerk.example.dev|${claims.subject}`,
  };
};
