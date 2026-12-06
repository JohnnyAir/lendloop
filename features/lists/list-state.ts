import type { PaginationStatus } from 'convex/react';

/** What a paginated list shows. Query errors go to the route's error boundary. */
export type ListState<T> =
  | Readonly<{ status: 'loading' }>
  | Readonly<{ status: 'empty' }>
  | Readonly<{
      status: 'ready';
      items: readonly T[];
      more: 'none' | 'available' | 'loading';
    }>;

const MORE_BY_STATUS = {
  CanLoadMore: 'available',
  LoadingMore: 'loading',
  Exhausted: 'none',
} as const;

/** The status and results of a `usePaginatedQuery` result. */
export type Page<T> = Readonly<{ status: PaginationStatus; results: readonly T[] }>;

/** The list state for a `usePaginatedQuery` result. */
export const toListState = <T>({ status, results }: Page<T>): ListState<T> => {
  if (status === 'LoadingFirstPage') return { status: 'loading' };
  if (results.length === 0) return { status: 'empty' };
  return { status: 'ready', items: results, more: MORE_BY_STATUS[status] };
};
