import { describe, expect, test } from 'vitest';
import { toSectionLabel } from './app-nav';

describe('toSectionLabel', () => {
  test.each([
    ['/app/tools', 'Browse tools'],
    ['/app/incoming', 'Incoming requests'],
    ['/app/admin', 'Admin'],
    ['/app/listings/new', 'My listings'],
    ['/app/toolshed', undefined],
    ['/app', undefined],
    ['/', undefined],
  ])('given %s, should return %s', (pathname, expected) => {
    const actual = toSectionLabel(pathname);

    expect(actual).toEqual(expected);
  });
});
