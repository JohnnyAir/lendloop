import { describe, expect, test } from 'vitest';
import { readPublicConvexUrl } from './public-env.ts';

describe('readPublicConvexUrl', () => {
  test('given an https URL, should return it', () => {
    const actual = readPublicConvexUrl('https://happy-otter-123.convex.cloud');
    const expected = 'https://happy-otter-123.convex.cloud';

    expect(actual).toEqual(expected);
  });

  test.each([
    ['missing', undefined],
    ['not a URL', 'convex'],
  ])('given a %s value, should throw an error naming the variable', (_label, value) => {
    const actual = () => readPublicConvexUrl(value);
    const expected = new Error(
      'Environment variable NEXT_PUBLIC_CONVEX_URL is not set to an http(s) URL.',
    );

    expect(actual).toThrow(expected);
  });
});
