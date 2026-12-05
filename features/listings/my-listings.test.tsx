// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { getFunctionName } from 'convex/server';
import type { api } from '@/convex/_generated/api';
import { PAGE_SIZE_MAX } from '@/convex/lib/paging';
import { toLocalDate } from '@/convex/model/time';
import { MyListings } from './my-listings';

const paginated = vi.hoisted(() =>
  vi.fn<(...args: readonly unknown[]) => unknown>(() => ({
    results: [],
    status: 'Exhausted',
    loadMore: vi.fn(),
  })),
);

vi.mock('convex/react', () => ({ usePaginatedQuery: paginated, useMutation: () => vi.fn() }));

afterEach(cleanup);

describe('MyListings', () => {
  test('given the page opens, should query only the caller’s listings for today', () => {
    render(<MyListings />);

    const actual = paginated.mock.calls.map(([query, ...rest]) => [
      getFunctionName(query as typeof api.tools.listMine),
      ...rest,
    ]);
    const expected = [
      ['tools:listMine', { asOf: toLocalDate(Date.now()) }, { initialNumItems: PAGE_SIZE_MAX }],
    ];

    expect(actual).toEqual(expected);
  });
});
