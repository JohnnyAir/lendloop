'use client';

import { useState } from 'react';
import { usePaginatedQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { PAGE_SIZE_MAX } from '@/convex/lib/paging';
import { toLocalDate } from '@/convex/model/time';
import { useNow } from '@/hooks/use-now';
import { toListState } from '@/features/lists/list-state';
import { RequestsTable, type RequestsTableCopy } from './requests-table';

const COPY: RequestsTableCopy = {
  party: 'borrower',
  otherParty: 'Lender',
  loading: 'Loading your requests',
  empty: 'You have not asked to borrow anything yet. Browse tools to find one.',
};

/** The caller's borrow requests and loans, newest first. */
export const MyRequests = () => {
  // Fixed for the life of the page, so statuses do not shift under the reader at midnight.
  const [asOf] = useState(() => toLocalDate(Date.now()));
  const now = useNow();
  const { results, status, loadMore } = usePaginatedQuery(
    api.requests.listMine,
    {},
    { initialNumItems: PAGE_SIZE_MAX },
  );
  return (
    <RequestsTable
      state={toListState({ status, results })}
      asOf={asOf}
      now={now}
      copy={COPY}
      otherNameOf={(request) => request.owner.firstName}
      onLoadMore={() => {
        loadMore(PAGE_SIZE_MAX);
      }}
    />
  );
};
