import { ConvexError } from 'convex/values';
import { describe, expect, test } from 'vitest';
import { toErrorCode } from './errors.ts';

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
