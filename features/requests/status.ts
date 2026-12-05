import {
  isOverdue,
  type CancelReason,
  type DeclineReason,
  type RequestState,
} from '@/convex/model/requests';
import { parseDateRange, type IsoDate } from '@/convex/model/time';

type BadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline';

export type StatusBadge = Readonly<{ label: string; variant: BadgeVariant }>;

type RequestView = Readonly<{
  startDate: string;
  endDate: string;
  state: RequestState;
}>;

const DECLINED: Readonly<Record<DeclineReason, string>> = {
  owner: 'Declined',
  overlap: 'Declined: dates taken',
};

const CANCELLED: Readonly<Record<CancelReason, string>> = {
  borrower: 'Cancelled',
  listing_removed: 'Cancelled: listing removed',
  expired: 'Expired',
};

/** True for an approved loan past its end date, by the model's single definition of overdue. */
export const isRequestOverdue = (request: RequestView, { asOf }: Readonly<{ asOf: IsoDate }>) => {
  const range = parseDateRange(request);
  return range !== null && isOverdue({ request: { ...range, state: request.state }, asOf });
};

/** The badge a request shows: its status and reason, and Overdue for a late loan. */
export const toStatusBadge = (
  request: RequestView,
  { asOf }: Readonly<{ asOf: IsoDate }>,
): StatusBadge => {
  const { state } = request;
  switch (state.status) {
    case 'pending':
      return { label: 'Pending', variant: 'secondary' };
    case 'approved':
      if (isRequestOverdue(request, { asOf })) return { label: 'Overdue', variant: 'destructive' };
      return request.startDate <= asOf
        ? { label: 'On loan', variant: 'default' }
        : { label: 'Approved', variant: 'default' };
    case 'declined':
      return { label: DECLINED[state.reason], variant: 'outline' };
    case 'cancelled':
      return { label: CANCELLED[state.reason], variant: 'outline' };
    case 'returned':
      return { label: 'Returned', variant: 'outline' };
  }
};
