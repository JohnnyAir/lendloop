import { ConvexError } from 'convex/values';
import { describe, expect, test } from 'vitest';
import { toErrorCode } from '@/convex/model/errors';
import { toErrorMessage } from './app-error.ts';

describe('toErrorCode', () => {
  test.each([
    ['a known Convex error code', new ConvexError({ code: 'FORBIDDEN' }), 'FORBIDDEN'],
    ['an unknown Convex error code', new ConvexError({ code: 'SOMETHING_ELSE' }), 'UNKNOWN'],
    ['a Convex error without a code', new ConvexError('message'), 'UNKNOWN'],
    ['a plain Error', new Error('boom'), 'UNKNOWN'],
    ['a non-error value', 'boom', 'UNKNOWN'],
  ])('given %s, should return %s', (_label, error, expected) => {
    const actual = toErrorCode(error);

    expect(actual).toEqual(expected);
  });
});

describe('toErrorMessage', () => {
  test('given a server error with internal text, should show only the generic message', () => {
    const actual = toErrorMessage(new Error('Server Error: users table index by_token failed'));
    const expected = 'Something went wrong. Please try again.';

    expect(actual).toEqual(expected);
  });

  test('given a known code, should show its friendly message', () => {
    const actual = toErrorMessage(new ConvexError({ code: 'EMAIL_UNVERIFIED' }));
    const expected = 'Please verify your email address with your account provider, then try again.';

    expect(actual).toEqual(expected);
  });
});
