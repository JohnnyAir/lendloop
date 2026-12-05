import { describe, expect, test } from 'vitest';
import { toListState } from './list-state';

describe('toListState', () => {
  test.each([
    ['the first page loading', 'LoadingFirstPage', [], { status: 'loading' }],
    ['no results', 'Exhausted', [], { status: 'empty' }],
    [
      'results with more to load',
      'CanLoadMore',
      [1],
      { status: 'ready', items: [1], more: 'available' },
    ],
    ['results loading more', 'LoadingMore', [1], { status: 'ready', items: [1], more: 'loading' }],
    ['every result loaded', 'Exhausted', [1, 2], { status: 'ready', items: [1, 2], more: 'none' }],
  ] as const)('given %s, should return %j', (_label, status, results, expected) => {
    const actual = toListState({ status, results });

    expect(actual).toEqual(expected);
  });
});
