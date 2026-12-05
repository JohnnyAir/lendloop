/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import schema from './schema.ts';

// Every module under convex/, loaded lazily; convex-test resolves functions from these paths.
export const modules = import.meta.glob('./**/*.*s');

/** A fresh in-memory Convex backend for one test. */
export const createTest = () => convexTest(schema, modules);

export type TestConvex = ReturnType<typeof createTest>;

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
