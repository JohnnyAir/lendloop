'use client';

import { useState } from 'react';
import { usePaginatedQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { PAGE_SIZE_MAX } from '@/convex/lib/paging';
import { toLocalDate } from '@/convex/model/time';
import type { Category } from '@/convex/model/validators';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { useSteadyList } from '@/features/lists/steady-list';
import { SteadyRegion } from '@/features/lists/steady-region';
import { CategoryFilter } from './category-filter';
import { ToolGrid } from './tool-grid';

/** All listed tools with today's availability, filterable by category and availability. */
export const ToolsBrowser = () => {
  // Fixed for the life of the page, so the list does not shift under the reader at midnight.
  const [asOf] = useState(() => toLocalDate(Date.now()));
  const [category, setCategory] = useState<Category | undefined>(undefined);
  const [availableOnly, setAvailableOnly] = useState(false);
  const { list, refreshing, onLoadMore } = useSteadyList(
    usePaginatedQuery(
      api.tools.list,
      {
        asOf,
        ...(category === undefined ? {} : { category }),
        ...(availableOnly ? { availableOnly } : {}),
      },
      { initialNumItems: PAGE_SIZE_MAX },
    ),
  );
  const filtered = category !== undefined || availableOnly;
  const filteredMessage = filtered ? 'No tools match these filters.' : undefined;
  const emptyMessage = refreshing ? 'Updating the list…' : filteredMessage;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <CategoryFilter value={category} onChange={setCategory} />
        <div className="flex items-center gap-2">
          <Checkbox
            id="available-only"
            checked={availableOnly}
            onCheckedChange={(checked) => {
              setAvailableOnly(checked === true);
            }}
          />
          <Label htmlFor="available-only">Show only available tools</Label>
        </div>
      </div>
      <SteadyRegion refreshing={refreshing}>
        <ToolGrid state={list} onLoadMore={onLoadMore} emptyMessage={emptyMessage} />
      </SteadyRegion>
    </div>
  );
};
