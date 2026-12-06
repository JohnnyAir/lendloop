'use client';

import { usePaginatedQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { PAGE_SIZE_MAX } from '@/convex/lib/paging';
import { useNow } from '@/hooks/use-now';
import { toListState } from '@/features/lists/list-state';
import { AdminDeliveriesTable, AdminWorkflowFailuresTable } from './admin-automation-tables';

const DELIVERY_COPY = {
  failed: { loading: 'Loading failed deliveries', empty: 'No delivery has failed.' },
  claimed: {
    loading: 'Loading deliveries awaiting confirmation',
    empty: 'Nothing is waiting for n8n to confirm it.',
  },
} as const;

const Deliveries = ({ status, now }: Readonly<{ status: 'failed' | 'claimed'; now: number }>) => {
  const {
    results,
    status: pageStatus,
    loadMore,
  } = usePaginatedQuery(
    api.admin.listAutomationFailures,
    { status },
    { initialNumItems: PAGE_SIZE_MAX },
  );
  return (
    <AdminDeliveriesTable
      state={toListState({ status: pageStatus, results })}
      now={now}
      copy={DELIVERY_COPY[status]}
      onLoadMore={() => {
        loadMore(PAGE_SIZE_MAX);
      }}
    />
  );
};

const WorkflowFailures = ({ now }: Readonly<{ now: number }>) => {
  const { results, status, loadMore } = usePaginatedQuery(
    api.admin.listWorkflowFailures,
    {},
    { initialNumItems: PAGE_SIZE_MAX },
  );
  return (
    <AdminWorkflowFailuresTable
      state={toListState({ status, results })}
      now={now}
      onLoadMore={() => {
        loadMore(PAGE_SIZE_MAX);
      }}
    />
  );
};

/** Automation problems for admins: failed and unconfirmed deliveries, and failed n8n runs. */
export const AdminAutomation = () => {
  const now = useNow();
  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Failed deliveries</h2>
        <p className="text-sm text-muted-foreground">
          Notifications and reminders Convex gave up on after its retries.
        </p>
        <Deliveries status="failed" now={now} />
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Awaiting confirmation</h2>
        <p className="text-sm text-muted-foreground">
          Claimed by n8n but not confirmed yet. If the claim expires unconfirmed, a notification
          moves to Failed deliveries. A reminder stays here as not confirmed: it is claimed again if
          the overdue workflow runs again that day, and otherwise the next day&apos;s run sends a
          new one.
        </p>
        <Deliveries status="claimed" now={now} />
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Failed n8n runs</h2>
        <WorkflowFailures now={now} />
      </section>
    </div>
  );
};
