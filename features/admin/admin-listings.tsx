'use client';

import { useState } from 'react';
import { usePaginatedQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { PAGE_SIZE_MAX } from '@/convex/lib/paging';
import { toLocalDate } from '@/convex/model/time';
import type { Category } from '@/convex/model/validators';
import { useSteadyList } from '@/features/lists/steady-list';
import { SteadyRegion } from '@/features/lists/steady-region';
import { CategoryFilter } from '@/features/tools/category-filter';
import { AdminListingsTable } from './admin-listings-table';

/** Every listed tool, filterable by category, for admins to remove. */
export const AdminListings = () => {
  const [asOf] = useState(() => toLocalDate(Date.now()));
  const [category, setCategory] = useState<Category | undefined>(undefined);
  const { list, refreshing, onLoadMore } = useSteadyList(
    usePaginatedQuery(api.tools.list, category === undefined ? { asOf } : { asOf, category }, {
      initialNumItems: PAGE_SIZE_MAX,
    }),
  );
  return (
    <div className="flex flex-col gap-4">
      <CategoryFilter value={category} onChange={setCategory} />
      <SteadyRegion refreshing={refreshing}>
        <AdminListingsTable state={list} onLoadMore={onLoadMore} />
      </SteadyRegion>
    </div>
  );
};
