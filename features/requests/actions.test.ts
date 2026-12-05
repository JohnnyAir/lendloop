import { describe, expect, test } from 'vitest';
import { actionsFor } from './actions';

describe('actionsFor', () => {
  test.each([
    ['pending', 'owner', ['approve', 'decline']],
    ['pending', 'borrower', ['cancel']],
    ['approved', 'owner', ['markReturned']],
    ['approved', 'borrower', []],
    ['declined', 'owner', []],
    ['cancelled', 'borrower', []],
    ['returned', 'owner', []],
  ] as const)('given a %s request and the %s, should offer %j', (status, party, expected) => {
    const actual = actionsFor({ status, party });

    expect(actual).toEqual(expected);
  });
});
