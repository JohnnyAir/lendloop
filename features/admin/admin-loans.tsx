'use client';

import { useState } from 'react';
import { usePaginatedQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { PAGE_SIZE_MAX } from '@/convex/lib/paging';
import { toLocalDate } from '@/convex/model/time';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { toListState } from '@/features/lists/list-state';
import { AdminLoansTable } from './admin-loans-table';

type LoanStatus = 'approved' | 'returned';

const isLoanStatus = (value: string): value is LoanStatus =>
  value === 'approved' || value === 'returned';

/** Every current or returned loan, for admins. */
export const AdminLoans = () => {
  // Fixed for the life of the page, so phases do not shift under the reader at midnight.
  const [asOf] = useState(() => toLocalDate(Date.now()));
  const [status, setStatus] = useState<LoanStatus>('approved');
  const {
    results,
    status: pageStatus,
    loadMore,
  } = usePaginatedQuery(api.admin.listLoans, { status, asOf }, { initialNumItems: PAGE_SIZE_MAX });
  return (
    <div className="flex flex-col gap-4">
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        aria-label="Show loans"
        value={status}
        onValueChange={(next) => {
          // Radix sends '' when the pressed item is clicked again; keep the current choice.
          if (isLoanStatus(next)) setStatus(next);
        }}
      >
        <ToggleGroupItem value="approved">Current</ToggleGroupItem>
        <ToggleGroupItem value="returned">Returned</ToggleGroupItem>
      </ToggleGroup>
      <AdminLoansTable
        state={toListState({ status: pageStatus, results })}
        onLoadMore={() => {
          loadMore(PAGE_SIZE_MAX);
        }}
      />
    </div>
  );
};
