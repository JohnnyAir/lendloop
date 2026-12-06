import type { Id } from '@/convex/_generated/dataModel';
import type { Activity } from '@/convex/model/activity';
import type { Party, RequestState } from '@/convex/model/requests';
import type { IsoDate } from '@/convex/model/time';
import type { Category } from '@/convex/model/validators';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { ListState } from '@/features/lists/list-state';
import { LoadMoreButton } from '@/features/lists/load-more-button';
import { ActivityDialog } from '@/features/automation/activity-dialog';
import { ActivityEntry } from '@/features/automation/activity-entry';
import { CATEGORY_LABELS } from '@/features/tools/categories';
import { cn } from '@/lib/utils';
import { actionsFor } from './actions';
import { formatDateRange } from './dates';
import { RequestAction } from './request-action';
import { isRequestOverdue, toStatusBadge } from './status';

/** What both request lists show of a request, from `requests.listMine` and `listIncoming`. */
export type RequestRow = Readonly<{
  requestId: Id<'borrowRequests'>;
  tool: Readonly<{ name: string; category: Category }>;
  startDate: string;
  endDate: string;
  note?: string;
  state: RequestState;
  /** The request's latest notification or reminder, or null before the first. */
  latestActivity: Activity | null;
}>;

/** How a list names the other party and itself, for the caller's side of the requests. */
export type RequestsTableCopy = Readonly<{
  /** The caller's side: decides which actions each row offers. */
  party: Party;
  /** Heading of the column naming the other party, such as "Lender". */
  otherParty: string;
  loading: string;
  empty: string;
}>;

const SKELETON_KEYS = ['a', 'b', 'c'] as const;

type RequestsTableProps<T extends RequestRow> = Readonly<{
  state: ListState<T>;
  /** Today's date, fixed for the page view, for the status and overdue marks. */
  asOf: IsoDate;
  /** The current time, for how long ago automation activity happened. */
  now: number;
  copy: RequestsTableCopy;
  /** The other party's first name on a row. */
  otherNameOf: (row: T) => string;
  onLoadMore: () => void;
}>;

/** A list of borrow requests with status, overdue highlighting and the caller's actions. */
export const RequestsTable = <T extends RequestRow>({
  state,
  asOf,
  now,
  copy,
  otherNameOf,
  onLoadMore,
}: RequestsTableProps<T>) => {
  switch (state.status) {
    case 'loading':
      return (
        <div role="status" aria-label={copy.loading} className="flex flex-col gap-2">
          {SKELETON_KEYS.map((key) => (
            <Skeleton key={key} className="h-10 w-full" />
          ))}
        </div>
      );
    case 'empty':
      return <p className="text-sm text-muted-foreground">{copy.empty}</p>;
    case 'ready':
      return (
        <div className="flex flex-col items-center gap-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tool</TableHead>
                <TableHead>Dates</TableHead>
                <TableHead>{copy.otherParty}</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.items.map((request) => {
                const badge = toStatusBadge(request, { asOf });
                const actions = actionsFor({ status: request.state.status, party: copy.party });
                return (
                  <TableRow
                    key={request.requestId}
                    className={cn(isRequestOverdue(request, { asOf }) && 'bg-destructive/5')}
                  >
                    <TableCell className="whitespace-normal">
                      <div className="font-medium">{request.tool.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {CATEGORY_LABELS[request.tool.category]}
                      </div>
                      {request.note !== undefined && (
                        <div className="mt-1 max-w-72 text-xs text-muted-foreground">
                          “{request.note}”
                        </div>
                      )}
                    </TableCell>
                    <TableCell>{formatDateRange(request)}</TableCell>
                    <TableCell>{otherNameOf(request)}</TableCell>
                    <TableCell className="whitespace-normal">
                      <div className="flex flex-col items-start gap-1">
                        <Badge variant={badge.variant}>{badge.label}</Badge>
                        {request.latestActivity !== null && (
                          <ActivityEntry activity={request.latestActivity} now={now} />
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-2">
                        <ActivityDialog
                          requestId={request.requestId}
                          toolName={request.tool.name}
                          now={now}
                        />
                        {actions.map((action) => (
                          <RequestAction
                            key={action}
                            action={action}
                            requestId={request.requestId}
                            toolName={request.tool.name}
                            variant={action === 'approve' ? 'default' : 'outline'}
                          />
                        ))}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <LoadMoreButton more={state.more} onLoadMore={onLoadMore} />
        </div>
      );
  }
};
