'use client';

import { usePaginatedQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { PAGE_SIZE_MAX } from '@/convex/lib/paging';
import { toListState } from '@/features/lists/list-state';
import { AdminUsersTable } from './admin-users-table';

/** Every user, newest first, for admins to mark Trusted Lenders. */
export const AdminUsers = () => {
  const { results, status, loadMore } = usePaginatedQuery(
    api.admin.listUsers,
    {},
    { initialNumItems: PAGE_SIZE_MAX },
  );
  return (
    <AdminUsersTable
      state={toListState({ status, results })}
      onLoadMore={() => {
        loadMore(PAGE_SIZE_MAX);
      }}
    />
  );
};
