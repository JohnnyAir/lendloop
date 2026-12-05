'use client';

import { useState } from 'react';
import { usePaginatedQuery } from 'convex/react';
import { PlusIcon } from 'lucide-react';
import { api } from '@/convex/_generated/api';
import { PAGE_SIZE_MAX } from '@/convex/lib/paging';
import { toLocalDate } from '@/convex/model/time';
import { Button } from '@/components/ui/button';
import { toListState } from '@/features/lists/list-state';
import { ToolFormSheet } from '@/features/tools/tool-form-sheet';
import { MyListingsTable } from './my-listings-table';

/** The caller's listings with a button to list a new tool. */
export const MyListings = () => {
  const [asOf] = useState(() => toLocalDate(Date.now()));
  const { results, status, loadMore } = usePaginatedQuery(
    api.tools.listMine,
    { asOf },
    { initialNumItems: PAGE_SIZE_MAX },
  );
  return (
    <div className="flex flex-col gap-6">
      <div>
        <ToolFormSheet
          trigger={
            <Button>
              <PlusIcon />
              List a tool
            </Button>
          }
        />
      </div>
      <MyListingsTable
        state={toListState({ status, results })}
        onLoadMore={() => {
          loadMore(PAGE_SIZE_MAX);
        }}
      />
    </div>
  );
};
