// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import type { PaginationStatus } from 'convex/react';
import { describe, expect, test, vi } from 'vitest';
import { PAGE_SIZE_MAX } from '@/convex/lib/paging';
import { toSteadyList, useSteadyList } from './steady-list';

const SHOWN = { status: 'CanLoadMore', results: ['drill'] } as const;

describe('toSteadyList', () => {
  test.each([
    [
      'the first load',
      { status: 'LoadingFirstPage', results: [] },
      undefined,
      false,
      { list: { status: 'loading' }, refreshing: false },
    ],
    [
      'a first page empty with more to come',
      { status: 'CanLoadMore', results: [] },
      undefined,
      true,
      { list: { status: 'loading' }, refreshing: false },
    ],
    [
      'new filters loading after a shown list',
      { status: 'LoadingFirstPage', results: [] },
      SHOWN,
      false,
      { list: { status: 'ready', items: ['drill'], more: 'loading' }, refreshing: true },
    ],
    [
      'new filters with an empty page and more to come',
      { status: 'CanLoadMore', results: [] },
      SHOWN,
      true,
      { list: { status: 'ready', items: ['drill'], more: 'loading' }, refreshing: true },
    ],
    [
      'new filters loaded',
      { status: 'Exhausted', results: ['rake'] },
      SHOWN,
      false,
      { list: { status: 'ready', items: ['rake'], more: 'none' }, refreshing: false },
    ],
    [
      'new filters matching nothing',
      { status: 'Exhausted', results: [] },
      SHOWN,
      false,
      { list: { status: 'empty' }, refreshing: false },
    ],
    [
      'show more still looking past pages with nothing new',
      { status: 'CanLoadMore', results: ['rake'] },
      undefined,
      true,
      { list: { status: 'ready', items: ['rake'], more: 'loading' }, refreshing: false },
    ],
  ] as const)('given %s, should return %j', (_label, live, previous, advancing, expected) => {
    const actual = toSteadyList<string>({ live, previous, advancing });

    expect(actual).toEqual(expected);
  });
});

type Result = Readonly<{
  status: PaginationStatus;
  results: readonly string[];
  loadMore: (numItems: number) => void;
}>;

const renderSteadyList = (initial: Result) =>
  renderHook((result: Result) => useSteadyList(result), { initialProps: initial });

describe('useSteadyList', () => {
  test('given a first page empty with more to come, should load the next page', () => {
    const loadMore = vi.fn();
    const { result } = renderSteadyList({ status: 'CanLoadMore', results: [], loadMore });

    const actual = { calls: loadMore.mock.calls, list: result.current.list };
    const expected = { calls: [[PAGE_SIZE_MAX]], list: { status: 'loading' } };

    expect(actual).toEqual(expected);
  });

  test('given show more answered by a page with nothing new, should load on', () => {
    const loadMore = vi.fn();
    const { result, rerender } = renderSteadyList({
      status: 'CanLoadMore',
      results: ['rake'],
      loadMore,
    });
    act(() => {
      result.current.onLoadMore();
    });
    rerender({ status: 'LoadingMore', results: ['rake'], loadMore });
    rerender({ status: 'CanLoadMore', results: ['rake'], loadMore });

    const actual = { calls: loadMore.mock.calls.length, list: result.current.list };
    const expected = {
      calls: 2,
      list: { status: 'ready', items: ['rake'], more: 'loading' },
    };

    expect(actual).toEqual(expected);
  });

  test('given show more answered with something new, should stop loading', () => {
    const loadMore = vi.fn();
    const { result, rerender } = renderSteadyList({
      status: 'CanLoadMore',
      results: ['rake'],
      loadMore,
    });
    act(() => {
      result.current.onLoadMore();
    });
    rerender({ status: 'CanLoadMore', results: ['rake', 'saw'], loadMore });

    const actual = { calls: loadMore.mock.calls.length, list: result.current.list };
    const expected = {
      calls: 1,
      list: { status: 'ready', items: ['rake', 'saw'], more: 'available' },
    };

    expect(actual).toEqual(expected);
  });

  test('given new arguments loading after a shown list, should keep showing it as refreshing', () => {
    const loadMore = vi.fn();
    const { result, rerender } = renderSteadyList({
      status: 'Exhausted',
      results: ['drill'],
      loadMore,
    });
    rerender({ status: 'LoadingFirstPage', results: [], loadMore });

    const actual = { list: result.current.list, refreshing: result.current.refreshing };
    const expected = {
      list: { status: 'ready', items: ['drill'], more: 'loading' },
      refreshing: true,
    };

    expect(actual).toEqual(expected);
  });

  test('given an answered request and the list then shrinking, should not load unasked', () => {
    const loadMore = vi.fn();
    const { result, rerender } = renderSteadyList({
      status: 'CanLoadMore',
      results: ['rake'],
      loadMore,
    });
    act(() => {
      result.current.onLoadMore();
    });
    rerender({ status: 'CanLoadMore', results: ['rake', 'saw'], loadMore });
    rerender({ status: 'CanLoadMore', results: ['rake'], loadMore });

    const actual = loadMore.mock.calls.length;
    const expected = 1;

    expect(actual).toEqual(expected);
  });
});
