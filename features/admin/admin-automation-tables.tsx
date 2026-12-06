import type { FunctionReturnType } from 'convex/server';
import type { api } from '@/convex/_generated/api';
import type { DeliveryErrorCode } from '@/convex/model/delivery';
import type { WorkflowErrorCode } from '@/convex/model/webhooks';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ActivityEntry, RelativeTime } from '@/features/automation/activity-entry';
import type { ListState } from '@/features/lists/list-state';
import { LoadMoreButton } from '@/features/lists/load-more-button';

export type AdminDelivery = FunctionReturnType<
  typeof api.admin.listAutomationFailures
>['page'][number];

export type AdminWorkflowFailure = FunctionReturnType<
  typeof api.admin.listWorkflowFailures
>['page'][number];

/** Why Convex gave up on a delivery, in words an admin can act on. */
export const DELIVERY_ERROR_LABELS: Readonly<Record<DeliveryErrorCode, string>> = {
  network_error: 'n8n could not be reached',
  http_4xx: 'n8n refused it (4xx)',
  http_5xx: 'n8n failed (5xx)',
  http_unexpected: 'Unexpected response',
  rate_limited: 'Rate limited',
  lease_expired: 'n8n never confirmed it',
  config_missing: 'Webhook not configured',
  data_missing: 'Request data missing',
};

/** What failed in an n8n run, as reported by the error workflow. */
export const WORKFLOW_ERROR_LABELS: Readonly<Record<WorkflowErrorCode, string>> = {
  SMTP_FAILED: 'Email could not be sent',
  CONVEX_HTTP_FAILED: 'Convex call failed',
  CODE_FAILED: 'Code step failed',
  TRIGGER_FAILED: 'Trigger failed',
  UNKNOWN: 'Unknown error',
};

const SKELETON_KEYS = ['a', 'b', 'c'] as const;

const Loading = ({ label }: Readonly<{ label: string }>) => (
  <div role="status" aria-label={label} className="flex flex-col gap-2">
    {SKELETON_KEYS.map((key) => (
      <Skeleton key={key} className="h-10 w-full" />
    ))}
  </div>
);

type AdminDeliveriesTableProps = Readonly<{
  state: ListState<AdminDelivery>;
  now: number;
  copy: Readonly<{ loading: string; empty: string }>;
  onLoadMore: () => void;
}>;

/** Notifications and reminders that failed or are not confirmed, with why and how often tried. */
export const AdminDeliveriesTable = ({
  state,
  now,
  copy,
  onLoadMore,
}: AdminDeliveriesTableProps) => {
  switch (state.status) {
    case 'loading':
      return <Loading label={copy.loading} />;
    case 'empty':
      return <p className="text-sm text-muted-foreground">{copy.empty}</p>;
    case 'ready':
      return (
        <div className="flex flex-col items-center gap-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tool</TableHead>
                <TableHead>What happened</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead className="text-right">Attempts</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.items.map((row) => (
                <TableRow key={row.activity.activityId}>
                  <TableCell className="font-medium">{row.tool.name}</TableCell>
                  <TableCell className="whitespace-normal">
                    <ActivityEntry activity={row.activity} now={now} />
                  </TableCell>
                  <TableCell>
                    {row.errorCode === undefined ? '—' : DELIVERY_ERROR_LABELS[row.errorCode]}
                  </TableCell>
                  <TableCell className="text-right">{row.attempts}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <LoadMoreButton more={state.more} onLoadMore={onLoadMore} />
        </div>
      );
  }
};

type AdminWorkflowFailuresTableProps = Readonly<{
  state: ListState<AdminWorkflowFailure>;
  now: number;
  onLoadMore: () => void;
}>;

/** n8n runs that failed, as the error workflow reported them. */
export const AdminWorkflowFailuresTable = ({
  state,
  now,
  onLoadMore,
}: AdminWorkflowFailuresTableProps) => {
  switch (state.status) {
    case 'loading':
      return <Loading label="Loading failed workflow runs" />;
    case 'empty':
      return <p className="text-sm text-muted-foreground">No n8n run has failed.</p>;
    case 'ready':
      return (
        <div className="flex flex-col items-center gap-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Workflow</TableHead>
                <TableHead>Step</TableHead>
                <TableHead>Error</TableHead>
                <TableHead>When</TableHead>
                <TableHead>Execution</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.items.map((row) => (
                <TableRow key={row.failureId}>
                  <TableCell className="font-medium">{row.workflowName}</TableCell>
                  <TableCell>{row.failedNode}</TableCell>
                  <TableCell>{WORKFLOW_ERROR_LABELS[row.errorCode]}</TableCell>
                  <TableCell>
                    <RelativeTime at={row.occurredAt} now={now} />
                  </TableCell>
                  <TableCell className="font-mono text-xs">{row.executionId}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <LoadMoreButton more={state.more} onLoadMore={onLoadMore} />
        </div>
      );
  }
};
