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
  party: 'owner',
  otherParty: 'Borrower',
  loading: 'Loading incoming requests',
  empty: 'No one has asked to borrow your tools yet.',
};

/** Requests to borrow the caller's tools, newest first, with approve, decline and return. */
export const IncomingRequests = () => {
  // Fixed for the life of the page, so statuses do not shift under the reader at midnight.
  const [asOf] = useState(() => toLocalDate(Date.now()));
  const now = useNow();
  const { results, status, loadMore } = usePaginatedQuery(
    api.requests.listIncoming,
    {},
    { initialNumItems: PAGE_SIZE_MAX },
  );
  return (
    <RequestsTable
      state={toListState({ status, results })}
      asOf={asOf}
      now={now}
      copy={COPY}
      otherNameOf={(request) => request.borrower.firstName}
      onLoadMore={() => {
        loadMore(PAGE_SIZE_MAX);
      }}
    />
  );
};
