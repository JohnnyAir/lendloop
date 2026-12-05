import type { FunctionReturnType } from 'convex/server';
import type { api } from '@/convex/_generated/api';
import type { LoanPhase } from '@/convex/model/requests';

type DeliveryStatus = FunctionReturnType<
  typeof api.admin.listLoans
>['page'][number]['lastDeliveryStatus'];

type BadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline';

/** How each loan phase is shown, and the badge style that signals it. */
export const LOAN_PHASE_BADGES: Readonly<
  Record<LoanPhase, Readonly<{ label: string; variant: BadgeVariant }>>
> = {
  upcoming: { label: 'Upcoming', variant: 'outline' },
  on_loan: { label: 'On loan', variant: 'secondary' },
  overdue: { label: 'Overdue', variant: 'destructive' },
  returned: { label: 'Returned', variant: 'outline' },
};

/** The latest notification's delivery status, in words. `none` means nothing was sent yet. */
export const DELIVERY_LABELS: Readonly<Record<DeliveryStatus, string>> = {
  none: 'None yet',
  queued: 'Queued',
  claimed: 'Sending',
  delivered: 'Delivered',
  failed: 'Failed',
};
