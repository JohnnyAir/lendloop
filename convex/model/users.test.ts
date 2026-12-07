import { describe, expect, test } from 'vitest';
import { toErrorCode } from './errors.ts';
import {
  EMAIL_MAX,
  FIRST_NAME_MAX,
  isAdminRole,
  parseEmail,
  parseFirstName,
  toProfile,
} from './users.ts';

const errorCodeOf = (run: () => unknown): string => {
  try {
    run();
    return 'no error';
  } catch (error) {
    return toErrorCode(error);
  }
};

describe('parseFirstName', () => {
  test.each([
    ['a plain name', 'Alice', 'Alice'],
    ['surrounding spaces', '  Alice ', 'Alice'],
    ['the longest allowed name', 'a'.repeat(FIRST_NAME_MAX), 'a'.repeat(FIRST_NAME_MAX)],
    ['one character too long', 'a'.repeat(FIRST_NAME_MAX + 1), null],
    ['an empty name', '   ', null],
    ['a missing name', undefined, null],
    ['a line feed', 'Ali\nce', null],
    ['a carriage return', 'Ali\rce', null],
    ['a NUL character', 'Ali\u0000ce', null],
    ['a C1 control character', 'Ali\u0085ce', null],
    ['a Unicode line separator', 'Ali ce', null],
  ])('given %s, should return %s', (_label, value, expected) => {
    const actual = parseFirstName(value);

    expect(actual).toEqual(expected);
  });
});

describe('parseEmail', () => {
  test.each([
    ['a plain address', 'alice@example.com', 'alice@example.com'],
    ['mixed case and spaces', ' Alice@Example.COM ', 'alice@example.com'],
    ['no domain dot', 'alice@example', null],
    ['two addresses', 'a@example.com, b@example.com', null],
    ['a header injection', 'alice@example.com\r\nBcc: x@example.com', null],
    ['too long', `${'a'.repeat(EMAIL_MAX)}@example.com`, null],
    ['missing', undefined, null],
  ])('given %s, should return %s', (_label, value, expected) => {
    const actual = parseEmail(value);

    expect(actual).toEqual(expected);
  });
});

describe('toProfile', () => {
  test('given a verified email and a first name, should return both normalised', () => {
    const actual = toProfile({
      givenName: ' Alice ',
      email: 'Alice@Example.com',
      emailVerified: true,
    });
    const expected = { firstName: 'Alice', email: 'alice@example.com' };

    expect(actual).toEqual(expected);
  });

  test('given an unusable first name, should use the fallback name', () => {
    const actual = toProfile({ givenName: 'A\nB', email: 'a@example.com', emailVerified: true });
    const expected = { firstName: 'Neighbour', email: 'a@example.com' };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['an unverified email', { email: 'a@example.com', emailVerified: false }],
    ['no verified-email claim', { email: 'a@example.com' }],
    ['an invalid email', { email: 'not-an-email', emailVerified: true }],
  ])('given %s, should throw EMAIL_UNVERIFIED', (_label, claims) => {
    const actual = errorCodeOf(() => toProfile(claims));
    const expected = 'EMAIL_UNVERIFIED';

    expect(actual).toEqual(expected);
  });
});

describe('isAdminRole', () => {
  test.each([
    ['admin', true],
    ['user', false],
  ] as const)('given the %s role, should answer %s', (role, expected) => {
    const actual = isAdminRole(role);

    expect(actual).toEqual(expected);
  });
});
