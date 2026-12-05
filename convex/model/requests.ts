import { appError } from './errors.ts';
import type { DateRange, IsoDate } from './time.ts';

export const DECLINE_REASONS = ['owner', 'overlap'] as const;
export const CANCEL_REASONS = ['borrower', 'listing_removed', 'expired'] as const;

export type DeclineReason = (typeof DECLINE_REASONS)[number];
export type CancelReason = (typeof CANCEL_REASONS)[number];
export type Reason = DeclineReason | CancelReason;

/** A borrow request's state. An approved request is a loan. */
export type RequestState =
  | Readonly<{ status: 'pending' }>
  | Readonly<{ status: 'approved'; approvedAt: number }>
  | Readonly<{ status: 'declined'; declinedAt: number; reason: DeclineReason }>
  | Readonly<{ status: 'cancelled'; cancelledAt: number; reason: CancelReason }>
  | Readonly<{ status: 'returned'; approvedAt: number; returnedAt: number }>;

export type RequestStatus = RequestState['status'];

export const REQUEST_STATUSES = [
  'pending',
  'approved',
  'declined',
  'cancelled',
  'returned',
] as const satisfies readonly RequestStatus[];

/** A status a request enters, with its reason. Creation enters `pending`. */
export type RequestEvent =
  | Readonly<{ status: 'pending' }>
  | Readonly<{ status: 'approved' }>
  | Readonly<{ status: 'declined'; reason: DeclineReason }>
  | Readonly<{ status: 'cancelled'; reason: CancelReason }>
  | Readonly<{ status: 'returned' }>;

/** A change to an existing request: every event except creation. */
export type RequestChange = Exclude<RequestEvent, { status: 'pending' }>;

export type Party = 'owner' | 'borrower';

type TransitionRow = Readonly<{
  from: RequestStatus;
  to: RequestChange['status'];
  reason: Reason | undefined;
  notify: Party;
}>;

/** The only status changes a request can make, and who each one notifies. */
export const TRANSITIONS: readonly TransitionRow[] = [
  { from: 'pending', to: 'approved', reason: undefined, notify: 'borrower' },
  { from: 'pending', to: 'declined', reason: 'owner', notify: 'borrower' },
  { from: 'pending', to: 'declined', reason: 'overlap', notify: 'borrower' },
  { from: 'pending', to: 'cancelled', reason: 'borrower', notify: 'owner' },
  { from: 'pending', to: 'cancelled', reason: 'listing_removed', notify: 'borrower' },
  { from: 'pending', to: 'cancelled', reason: 'expired', notify: 'borrower' },
  { from: 'approved', to: 'cancelled', reason: 'listing_removed', notify: 'borrower' },
  { from: 'approved', to: 'returned', reason: undefined, notify: 'borrower' },
];

const reasonOf = (event: RequestEvent): Reason | undefined =>
  'reason' in event ? event.reason : undefined;

const findTransition = (from: RequestStatus, change: RequestChange) =>
  TRANSITIONS.find(
    (row) => row.from === from && row.to === change.status && row.reason === reasonOf(change),
  );

/** True when the transition table allows this change from this status. */
export const canTransition = (from: RequestStatus, change: RequestChange): boolean =>
  findTransition(from, change) !== undefined;

/** The state after the change, at `at`. Throws CONFLICT when the table does not allow it. */
export const transition = (
  state: RequestState,
  change: RequestChange,
  at: number,
): RequestState => {
  if (!canTransition(state.status, change)) throw appError('CONFLICT');
  switch (change.status) {
    case 'approved':
      return { status: 'approved', approvedAt: at };
    case 'declined':
      return { status: 'declined', declinedAt: at, reason: change.reason };
    case 'cancelled':
      return { status: 'cancelled', cancelledAt: at, reason: change.reason };
    case 'returned':
      // Already guaranteed by the table; repeated so the type narrows to the approved state.
      if (state.status !== 'approved') throw appError('CONFLICT');
      return { status: 'returned', approvedAt: state.approvedAt, returnedAt: at };
  }
};

/** Who hears about a request entering this status: creation tells the owner. */
export const selectRecipient = (event: RequestEvent): Party => {
  if (event.status === 'pending') return 'owner';
  const row = TRANSITIONS.find(
    ({ to, reason }) => to === event.status && reason === reasonOf(event),
  );
  if (row === undefined) throw new Error(`No transition enters ${event.status}`);
  return row.notify;
};

/** The idempotency key of the notification for a request entering this status. */
export const notificationKey = ({
  requestId,
  event,
}: Readonly<{ requestId: string; event: RequestEvent }>): string => {
  const reason = reasonOf(event);
  return reason === undefined
    ? `notify:${requestId}:${event.status}`
    : `notify:${requestId}:${event.status}:${reason}`;
};

/** The idempotency key of a request's overdue reminder for one day. */
export const reminderKey = ({
  requestId,
  date,
}: Readonly<{ requestId: string; date: IsoDate }>): string => `reminder:${requestId}:${date}`;

export type Loan = DateRange & Readonly<{ state: RequestState }>;

/** The last day a loan blocks its tool: its end date, or today while it is not returned. */
export const effectiveEndDate = ({
  loan,
  asOf,
}: Readonly<{ loan: DateRange; asOf: IsoDate }>): IsoDate =>
  loan.endDate < asOf ? asOf : loan.endDate;

/** True for an approved, unreturned loan whose end date has passed. Due today is not overdue. */
export const isOverdue = ({ loan, asOf }: Readonly<{ loan: Loan; asOf: IsoDate }>): boolean =>
  loan.state.status === 'approved' && loan.endDate < asOf;

/** The part of a tool's listing that availability depends on. */
export type ListingStatus = Readonly<{ status: 'listed' | 'removed' }>;

export type Availability = 'available' | 'on_loan' | 'overdue' | 'removed';

/** A tool's availability on `asOf`, from its listing and its loans. Never stored. */
export const deriveAvailability = ({
  listing,
  loans,
  asOf,
}: Readonly<{ listing: ListingStatus; loans: readonly Loan[]; asOf: IsoDate }>): Availability => {
  if (listing.status === 'removed') return 'removed';
  const active = loans.filter(({ state }) => state.status === 'approved');
  if (active.some((loan) => isOverdue({ loan, asOf }))) return 'overdue';
  if (active.some(({ startDate }) => startDate <= asOf)) return 'on_loan';
  return 'available';
};
