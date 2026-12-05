'use client';

import { useState } from 'react';
import { usePaginatedQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { PAGE_SIZE_MAX } from '@/convex/lib/paging';
import { toLocalDate } from '@/convex/model/time';
import type { Category } from '@/convex/model/validators';
import { CategoryFilter } from './category-filter';
import { toListState } from '@/features/lists/list-state';
import { ToolGrid } from './tool-grid';

/** All listed tools with today's availability, filterable by category. */
export const ToolsBrowser = () => {
  // Fixed for the life of the page, so the list does not shift under the reader at midnight.
  const [asOf] = useState(() => toLocalDate(Date.now()));
  const [category, setCategory] = useState<Category | undefined>(undefined);
  const { results, status, loadMore } = usePaginatedQuery(
    api.tools.list,
    category === undefined ? { asOf } : { asOf, category },
    { initialNumItems: PAGE_SIZE_MAX },
  );
  return (
    <div className="flex flex-col gap-6">
      <CategoryFilter value={category} onChange={setCategory} />
      <ToolGrid
        state={toListState({ status, results })}
        onLoadMore={() => {
          loadMore(PAGE_SIZE_MAX);
        }}
      />
    </div>
  );
};
