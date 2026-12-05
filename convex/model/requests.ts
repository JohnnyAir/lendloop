import { appError } from './errors.ts';
import { doRangesOverlap, type DateRange, type IsoDate } from './time.ts';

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

/** Who makes a change: a party to the request, or the system (cron, cascade, auto-decline). */
export type Actor = Party | 'system';

type TransitionRow = Readonly<{
  from: RequestStatus;
  to: RequestChange['status'];
  reason: Reason | undefined;
  actor: Actor;
  notify: Party;
}>;

/** The only status changes a request can make, who may make each, and who it notifies. */
export const TRANSITIONS: readonly TransitionRow[] = [
  { from: 'pending', to: 'approved', reason: undefined, actor: 'owner', notify: 'borrower' },
  { from: 'pending', to: 'declined', reason: 'owner', actor: 'owner', notify: 'borrower' },
  { from: 'pending', to: 'declined', reason: 'overlap', actor: 'system', notify: 'borrower' },
  { from: 'pending', to: 'cancelled', reason: 'borrower', actor: 'borrower', notify: 'owner' },
  {
    from: 'pending',
    to: 'cancelled',
    reason: 'listing_removed',
    actor: 'system',
    notify: 'borrower',
  },
  { from: 'pending', to: 'cancelled', reason: 'expired', actor: 'system', notify: 'borrower' },
  {
    from: 'approved',
    to: 'cancelled',
    reason: 'listing_removed',
    actor: 'system',
    notify: 'borrower',
  },
  { from: 'approved', to: 'returned', reason: undefined, actor: 'owner', notify: 'borrower' },
];

const reasonOf = (event: RequestEvent): Reason | undefined =>
  'reason' in event ? event.reason : undefined;

/** Matches table rows that enter the event's status for the event's reason. */
const entersEvent =
  (event: RequestEvent) =>
  (row: TransitionRow): boolean =>
    row.to === event.status && row.reason === reasonOf(event);

type TransitionInput = Readonly<{ from: RequestStatus; change: RequestChange; actor: Actor }>;

/** True when the transition table lets this actor make this change from this status. */
export const canTransition = ({ from, change, actor }: TransitionInput): boolean =>
  TRANSITIONS.some((row) => row.from === from && row.actor === actor && entersEvent(change)(row));

/**
 * The state after `actor` makes the change at `now`. Throws CONFLICT when the table does not
 * allow it.
 */
export const transition = (
  state: RequestState,
  { change, actor, now }: Readonly<{ change: RequestChange; actor: Actor; now: number }>,
): RequestState => {
  if (!canTransition({ from: state.status, change, actor })) throw appError('CONFLICT');
  switch (change.status) {
    case 'approved':
      return { status: 'approved', approvedAt: now };
    case 'declined':
      return { status: 'declined', declinedAt: now, reason: change.reason };
    case 'cancelled':
      return { status: 'cancelled', cancelledAt: now, reason: change.reason };
    case 'returned':
      // Already guaranteed by the table; repeated so the type narrows to the approved state.
      if (state.status !== 'approved') throw appError('CONFLICT');
      return { status: 'returned', approvedAt: state.approvedAt, returnedAt: now };
  }
};

/** Who hears about a request entering this status: creation tells the owner. */
export const selectRecipient = (event: RequestEvent): Party => {
  if (event.status === 'pending') return 'owner';
  const row = TRANSITIONS.find(entersEvent(event));
  // Unreachable while every RequestChange has a table row; the test table pins that.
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

/** A request with its dates. Only an approved request is a loan that blocks its tool. */
export type DatedRequest = DateRange & Readonly<{ state: RequestState }>;

/**
 * The last day an unreturned loan blocks its tool: its end date, or today once that has passed,
 * because the tool is not back yet.
 */
export const effectiveEndDate = ({
  range,
  asOf,
}: Readonly<{ range: DateRange; asOf: IsoDate }>): IsoDate =>
  range.endDate < asOf ? asOf : range.endDate;

/** The days an approved, unreturned loan blocks its tool, as of `asOf`. */
export const blockedRange = ({
  range,
  asOf,
}: Readonly<{ range: DateRange; asOf: IsoDate }>): DateRange => ({
  startDate: range.startDate,
  endDate: effectiveEndDate({ range, asOf }),
});

/** True when a loan blocks at least one day of `range`, as of `asOf`. */
export const doesLoanBlock = ({
  loan,
  range,
  asOf,
}: Readonly<{ loan: DateRange; range: DateRange; asOf: IsoDate }>): boolean =>
  doRangesOverlap(blockedRange({ range: loan, asOf }), range);

/** True for an approved, unreturned loan whose end date has passed. Due today is not overdue. */
export const isOverdue = ({
  request,
  asOf,
}: Readonly<{ request: DatedRequest; asOf: IsoDate }>): boolean =>
  request.state.status === 'approved' && request.endDate < asOf;

/** Stored statuses of a loan: a request becomes a loan once approved. */
export const LOAN_STATUSES = ['approved', 'returned'] as const;

export type LoanStatus = (typeof LOAN_STATUSES)[number];

/** True for a stored loan status. */
export const isLoanStatus = (value: string): value is LoanStatus =>
  (LOAN_STATUSES as readonly string[]).includes(value);

export const LOAN_PHASES = ['upcoming', 'on_loan', 'overdue', 'returned'] as const;

export type LoanPhase = (typeof LOAN_PHASES)[number];

/**
 * Where a loan stands on `asOf`: not started, out, overdue (by `isOverdue`) or returned. A
 * request that was never approved is not a loan, so it has no phase.
 */
export const loanPhase = ({
  request,
  asOf,
}: Readonly<{ request: DatedRequest; asOf: IsoDate }>): LoanPhase | null => {
  switch (request.state.status) {
    case 'returned':
      return 'returned';
    case 'approved':
      if (isOverdue({ request, asOf })) return 'overdue';
      return request.startDate > asOf ? 'upcoming' : 'on_loan';
    case 'pending':
    case 'declined':
    case 'cancelled':
      return null;
  }
};

export const REMOVAL_REASONS = ['owner_removed', 'admin_removed'] as const;

export type RemovalReason = (typeof REMOVAL_REASONS)[number];

/** The part of a tool's listing that availability depends on. */
export type ListingStatus = Readonly<{ status: 'listed' | 'removed' }>;

export const AVAILABILITIES = ['available', 'on_loan', 'overdue', 'removed'] as const;

export type Availability = (typeof AVAILABILITIES)[number];

/**
 * A tool's availability on `asOf`, from its listing and its requests. Never stored. A loan
 * blocks the tool on the same days the approval overlap check uses.
 */
export const deriveAvailability = ({
  listing,
  requests,
  asOf,
}: Readonly<{
  listing: ListingStatus;
  requests: readonly DatedRequest[];
  asOf: IsoDate;
}>): Availability => {
  if (listing.status === 'removed') return 'removed';
  const loans = requests.filter(({ state }) => state.status === 'approved');
  if (loans.some((request) => isOverdue({ request, asOf }))) return 'overdue';
  const today = { startDate: asOf, endDate: asOf };
  if (loans.some((loan) => doesLoanBlock({ loan, range: today, asOf }))) return 'on_loan';
  return 'available';
};
