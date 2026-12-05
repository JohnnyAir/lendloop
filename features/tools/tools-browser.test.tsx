// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { getFunctionName } from 'convex/server';
import type { api } from '@/convex/_generated/api';
import { PAGE_SIZE_MAX } from '@/convex/lib/paging';
import { toLocalDate } from '@/convex/model/time';
import { ToolsBrowser } from './tools-browser';

const paginated = vi.hoisted(() =>
  vi.fn<(...args: readonly unknown[]) => unknown>(() => ({
    results: [],
    status: 'Exhausted',
    loadMore: vi.fn(),
  })),
);

vi.mock('convex/react', () => ({ usePaginatedQuery: paginated, useMutation: () => vi.fn() }));

afterEach(() => {
  cleanup();
  paginated.mockClear();
});

describe('ToolsBrowser', () => {
  test('given a category chosen, should query listed tools for today in that category', () => {
    const asOf = toLocalDate(Date.now());
    render(<ToolsBrowser />);
    fireEvent.click(screen.getByRole('radio', { name: 'Garden' }));

    const actual = paginated.mock.calls.map(([query, ...rest]) => [
      getFunctionName(query as typeof api.tools.list),
      ...rest,
    ]);
    const expected = [
      ['tools:list', { asOf }, { initialNumItems: PAGE_SIZE_MAX }],
      ['tools:list', { asOf, category: 'garden' }, { initialNumItems: PAGE_SIZE_MAX }],
    ];

    expect(actual).toEqual(expected);
  });
});
