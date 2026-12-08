import { appError } from './errors.ts';
import { hasControlCharacters, parseText } from './text.ts';

/** Longest first name stored; longer names from the identity provider are not used. */
export const FIRST_NAME_MAX = 50;
/** Longest email address allowed by RFC 5321. */
export const EMAIL_MAX = 254;
/** Shown when the identity provider has no usable first name. */
export const FALLBACK_FIRST_NAME = 'Neighbour';

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

/** The identity claims LendLoop reads from the Clerk token. */
export type IdentityClaims = Readonly<{
  givenName?: string | undefined;
  email?: string | undefined;
  emailVerified?: boolean | undefined;
}>;

export type Profile = Readonly<{ firstName: string; email: string }>;

/** A trimmed first name, or null when it is empty, too long or has control characters. */
export const parseFirstName = (value: string | undefined): string | null =>
  parseText(value, { max: FIRST_NAME_MAX });

/** A trimmed, lower-cased email address, or null when it is not a plausible single address. */
export const parseEmail = (value: string | undefined): string | null => {
  const trimmed = value?.trim().toLowerCase() ?? '';
  return trimmed.length <= EMAIL_MAX && !hasControlCharacters(trimmed) && EMAIL_SHAPE.test(trimmed)
    ? trimmed
    : null;
};

/**
 * The stored profile for a verified identity. The email must be present and verified,
 * because notifications go to it; a missing first name falls back to a neutral one.
 */
export const toProfile = ({ givenName, email, emailVerified }: IdentityClaims): Profile => {
  const parsedEmail = parseEmail(email);
  if (parsedEmail === null || emailVerified !== true) throw appError('EMAIL_UNVERIFIED');
  return { firstName: parseFirstName(givenName) ?? FALLBACK_FIRST_NAME, email: parsedEmail };
};

export const ROLES = ['user', 'admin'] as const;

export type Role = (typeof ROLES)[number];

/** True for the admin role. The only place the admin rule is written, server and client. */
export const isAdminRole = (role: Role): boolean => role === 'admin';

/** True when an admin has marked the user a Trusted Lender. */
export const isTrustedLender = ({
  trustedLender,
}: Readonly<{ trustedLender?: unknown }>): boolean => trustedLender !== undefined;
