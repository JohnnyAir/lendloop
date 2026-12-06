import { useEffect, useState } from 'react';
import { PAGE_SIZE_MAX } from '@/convex/lib/paging';
import { toListState, type ListState, type Page } from './list-state';

type PaginatedResult<T> = Page<T> & Readonly<{ loadMore: (numItems: number) => void }>;

/** What a list shows, and whether it is an earlier result kept on screen while new ones load. */
export type SteadyList<T> = Readonly<{ list: ListState<T>; refreshing: boolean }>;

/** Something to list, or the confirmed end of the list. A filtered page can be empty with more to come. */
const isShowable = <T>({ status, results }: Page<T>): boolean =>
  status === 'Exhausted' || (status !== 'LoadingFirstPage' && results.length > 0);

const isSamePage = <T>(a: Page<T> | undefined, b: Page<T>): boolean =>
  a?.status === b.status &&
  a.results.length === b.results.length &&
  a.results.every((item, index) => item === b.results[index]);

const withMoreLoading = <T>(list: ListState<T>): ListState<T> =>
  list.status === 'ready' ? { ...list, more: 'loading' } : list;

/**
 * The list to show. A showable live result is shown as is (its "more" still loading while
 * `advancing`). Otherwise the last showable result stays on screen, marked `refreshing`, so the
 * list does not drop to a skeleton and back; with none yet, it is loading.
 */
export const toSteadyList = <T>({
  live,
  previous,
  advancing,
}: Readonly<{
  live: Page<T>;
  previous: Page<T> | undefined;
  /** Still loading pages because the last ones added nothing to show. */
  advancing: boolean;
}>): SteadyList<T> => {
  if (isShowable(live)) {
    const list = toListState(live);
    return { list: advancing ? withMoreLoading(list) : list, refreshing: false };
  }
  if (previous === undefined) return { list: { status: 'loading' }, refreshing: false };
  return { list: withMoreLoading(toListState(previous)), refreshing: true };
};

/**
 * A `usePaginatedQuery` result as a steady list. Keeps the last shown result on screen while new
 * arguments load, and, because a filter can leave a page empty with more to come, keeps loading
 * pages until the reader's request is answered: something to show for a new list, something new
 * after "Show more", or the end of the list.
 */
export const useSteadyList = <T>(
  { status, results, loadMore }: PaginatedResult<T>,
  { pageSize = PAGE_SIZE_MAX }: Readonly<{ pageSize?: number }> = {},
): SteadyList<T> & Readonly<{ onLoadMore: () => void }> => {
  const live = { status, results };
  const [previous, setPrevious] = useState<Page<T> | undefined>(undefined);
  // The fewest results that answer the open request: 1 for a new list, one more than were
  // shown when the reader asked for more. Back to 1 once answered or when a new list starts, so
  // a list that later shrinks (a tool goes on loan) does not load pages nobody asked for.
  const [wanted, setWanted] = useState(1);
  // Derived state, set during render; only when the shown page or the request really changes.
  if (isShowable(live) && !isSamePage(previous, live)) setPrevious(live);
  if (wanted !== 1 && (status === 'LoadingFirstPage' || results.length >= wanted)) setWanted(1);

  const advancing = status === 'CanLoadMore' && results.length < wanted;
  useEffect(() => {
    if (advancing) loadMore(pageSize);
  }, [advancing, loadMore, pageSize]);

  return {
    ...toSteadyList({ live, previous, advancing }),
    // The effect above does the loading, so there is one place that calls loadMore.
    onLoadMore: () => {
      setWanted(results.length + 1);
    },
  };
};
