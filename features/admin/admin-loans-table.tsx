import type { FunctionReturnType } from 'convex/server';
import type { api } from '@/convex/_generated/api';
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
import { ActivityDialog } from '@/features/automation/activity-dialog';
import { ActivityEntry } from '@/features/automation/activity-entry';
import type { ListState } from '@/features/lists/list-state';
import { LoadMoreButton } from '@/features/lists/load-more-button';
import { LOAN_PHASE_BADGES } from './labels';

export type AdminLoan = FunctionReturnType<typeof api.admin.listLoans>['page'][number];

const SKELETON_KEYS = ['a', 'b', 'c'] as const;

type AdminLoansTableProps = Readonly<{
  state: ListState<AdminLoan>;
  /** The current time, for how long ago the latest notification happened. */
  now: number;
  onLoadMore: () => void;
}>;

/** Loans with both parties, dates, phase and the latest notification status. Pure display. */
export const AdminLoansTable = ({ state, now, onLoadMore }: AdminLoansTableProps) => {
  switch (state.status) {
    case 'loading':
      return (
        <div role="status" aria-label="Loading loans" className="flex flex-col gap-2">
          {SKELETON_KEYS.map((key) => (
            <Skeleton key={key} className="h-10 w-full" />
          ))}
        </div>
      );
    case 'empty':
      return <p className="text-sm text-muted-foreground">No loans here.</p>;
    case 'ready':
      return (
        <div className="flex flex-col items-center gap-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tool</TableHead>
                <TableHead>Lender</TableHead>
                <TableHead>Borrower</TableHead>
                <TableHead>Dates</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last notification</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.items.map((loan) => {
                const phase = LOAN_PHASE_BADGES[loan.phase];
                return (
                  <TableRow key={loan.requestId}>
                    <TableCell className="font-medium">{loan.tool.name}</TableCell>
                    <TableCell>{loan.owner.firstName}</TableCell>
                    <TableCell>{loan.borrower.firstName}</TableCell>
                    <TableCell>
                      {loan.startDate} to {loan.endDate}
                    </TableCell>
                    <TableCell>
                      <Badge variant={phase.variant}>{phase.label}</Badge>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <div className="flex items-center gap-2">
                        {loan.latestActivity === null ? (
                          <span className="text-xs text-muted-foreground">None yet</span>
                        ) : (
                          <ActivityEntry activity={loan.latestActivity} now={now} />
                        )}
                        <ActivityDialog
                          requestId={loan.requestId}
                          toolName={loan.tool.name}
                          now={now}
                        />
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
