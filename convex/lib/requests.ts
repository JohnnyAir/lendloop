import { internal } from '../_generated/api';
import type { Doc, Id } from '../_generated/dataModel';
import type { ActionCtx, MutationCtx, QueryCtx } from '../_generated/server';
import { appError } from '../model/errors.ts';
import type { PushedNotice } from '../model/notifications.ts';
import {
  blockedRange,
  doesLoanBlock,
  notificationKey,
  transition,
  type Actor,
  type RequestChange,
  type RequestEvent,
} from '../model/requests.ts';
import {
  BOOKING_HORIZON_DAYS,
  parseDateRange,
  type DateRange,
  type IsoDate,
} from '../model/time.ts';

/**
 * A stored request's dates. Dates are validated on write, so a row that fails here is corrupt
 * and must fail loudly rather than look free.
 */
export const toStoredRange = (request: Doc<'borrowRequests'>): DateRange => {
  const range = parseDateRange(request);
  if (range === null) throw new Error('Stored request has an invalid date');
  return range;
};

/**
 * True when an approved, unreturned loan on the tool blocks any day of `range`. Approved loans
 * never overlap, so of the loans starting by the range's end, the latest-starting one also
 * ends last and blocks longest: reading that one row is enough.
 */
export const isRangeBooked = async (
  ctx: QueryCtx,
  { toolId, range, asOf }: Readonly<{ toolId: Id<'tools'>; range: DateRange; asOf: IsoDate }>,
): Promise<boolean> => {
  const loan = await ctx.db
    .query('borrowRequests')
    .withIndex('by_tool_status', (q) =>
      q.eq('toolId', toolId).eq('state.status', 'approved').lte('startDate', range.endDate),
    )
    .order('desc')
    .first();
  return loan !== null && doesLoanBlock({ loan: toStoredRange(loan), range, asOf });
};

/**
 * The days a tool is booked from `asOf` on, oldest first, as `isRangeBooked` sees them. Loans
 * already started merge into one range from the earliest start to the day the tool is due
 * back (or `asOf` while it is overdue): approved loans never overlap, so the latest-started
 * one ends last. Loans starting after `asOf` are listed as they are; they start within the
 * booking horizon of the day they were approved, so for today's `asOf` there are at most
 * BOOKING_HORIZON_DAYS of them. The read is capped there whatever `asOf` a caller sends, so an
 * `asOf` behind the server's today can miss the farthest loans; `requests.create` still
 * rejects any overlap with them.
 */
export const listBookedRanges = async (
  ctx: QueryCtx,
  { toolId, asOf }: Readonly<{ toolId: Id<'tools'>; asOf: IsoDate }>,
): Promise<readonly DateRange[]> => {
  const startedBy = () =>
    ctx.db
      .query('borrowRequests')
      .withIndex('by_tool_status', (q) =>
        q.eq('toolId', toolId).eq('state.status', 'approved').lte('startDate', asOf),
      );
  const earliest = await startedBy().first();
  const latestStarted = await startedBy().order('desc').first();
  const upcoming = await ctx.db
    .query('borrowRequests')
    .withIndex('by_tool_status', (q) =>
      q.eq('toolId', toolId).eq('state.status', 'approved').gt('startDate', asOf),
    )
    .take(BOOKING_HORIZON_DAYS);
  const started =
    earliest === null || latestStarted === null
      ? []
      : [
          blockedRange({
            range: {
              startDate: toStoredRange(earliest).startDate,
              endDate: toStoredRange(latestStarted).endDate,
            },
            asOf,
          }),
        ];
  return [...started, ...upcoming.map(toStoredRange)];
};

/** The most pending requests one tool can have, which bounds the work an approval does. */
export const PENDING_PER_TOOL_MAX = 50;

/**
 * Checks a tool can take one more pending request from this borrower: one open request per
 * borrower per tool (DUPLICATE_REQUEST), and at most PENDING_PER_TOOL_MAX in all
 * (REQUEST_LIMIT). The cap bounds the reads in `declineOverlapping` and
 * `cancelForRemovedListing`; the per-borrower rule stops one user filling it.
 */
export const requirePendingCapacity = async (
  ctx: QueryCtx,
  { toolId, borrowerId }: Readonly<{ toolId: Id<'tools'>; borrowerId: Id<'users'> }>,
): Promise<void> => {
  const own = await ctx.db
    .query('borrowRequests')
    .withIndex('by_borrower_tool_status', (q) =>
      q.eq('borrowerId', borrowerId).eq('toolId', toolId).eq('state.status', 'pending'),
    )
    .first();
  if (own !== null) throw appError('DUPLICATE_REQUEST');
  const pending = await ctx.db
    .query('borrowRequests')
    .withIndex('by_tool_status', (q) => q.eq('toolId', toolId).eq('state.status', 'pending'))
    .take(PENDING_PER_TOOL_MAX);
  if (pending.length >= PENDING_PER_TOOL_MAX) throw appError('REQUEST_LIMIT');
};

/**
 * The request a request notification or reminder is about. Null when the row has none, which
 * only lender notices lack, or when the request is gone, which nothing in the app does.
 */
export const requestOf = async (
  ctx: QueryCtx,
  row: Doc<'automationEvents'>,
): Promise<Doc<'borrowRequests'> | null> =>
  row.requestId === undefined ? null : ctx.db.get('borrowRequests', row.requestId);

/**
 * Adds a notification to the outbox and schedules its delivery, which runs once this mutation
 * commits. A key that is already in the outbox adds nothing, so a retried mutation cannot
 * notify twice.
 */
export const enqueueNotification = async (
  ctx: MutationCtx,
  {
    idempotencyKey,
    requestId,
    notice,
  }: Readonly<{
    idempotencyKey: string;
    requestId?: Id<'borrowRequests'>;
    notice: PushedNotice<Doc<'automationEvents'>['notice']>;
  }>,
): Promise<void> => {
  const existing = await ctx.db
    .query('automationEvents')
    .withIndex('by_key', (q) => q.eq('idempotencyKey', idempotencyKey))
    .first();
  if (existing !== null) return;
  const eventId = await ctx.db.insert('automationEvents', {
    ...(requestId === undefined ? {} : { requestId }),
    idempotencyKey,
    notice,
    delivery: { status: 'queued', attempts: 0 },
  });
  await ctx.scheduler.runAfter(0, internal.automation.deliver, { eventId, attempt: 1 });
};

/** Adds the notification for a request entering a status to the outbox. */
export const enqueueEvent = (
  ctx: MutationCtx,
  { requestId, event }: Readonly<{ requestId: Id<'borrowRequests'>; event: RequestEvent }>,
): Promise<void> =>
  enqueueNotification(ctx, {
    idempotencyKey: notificationKey({ requestId, event }),
    requestId,
    notice: { kind: 'request_notification', event },
  });

/**
 * The only way a request changes status: checks the transition table (CONFLICT when the change
 * is not allowed for this actor), saves the new state and enqueues its notification.
 */
export const applyTransition = async (
  ctx: MutationCtx,
  {
    request,
    change,
    actor,
    now,
  }: Readonly<{ request: Doc<'borrowRequests'>; change: RequestChange; actor: Actor; now: number }>,
): Promise<void> => {
  const state = transition(request.state, { change, actor, now });
  await ctx.db.patch('borrowRequests', request._id, { state });
  await enqueueEvent(ctx, { requestId: request._id, event: change });
};

/** Makes the same system change to each request, as the cron, a cascade or auto-decline. */
export const applySystemChange = (
  ctx: MutationCtx,
  {
    requests,
    change,
    now,
  }: Readonly<{ requests: readonly Doc<'borrowRequests'>[]; change: RequestChange; now: number }>,
) =>
  Promise.all(
    requests.map((request) => applyTransition(ctx, { request, change, actor: 'system', now })),
  );

/** Declines, as `overlap`, the tool's other pending requests that share a day with the loan. */
export const declineOverlapping = async (
  ctx: MutationCtx,
  { loan, now }: Readonly<{ loan: Doc<'borrowRequests'>; now: number }>,
): Promise<void> => {
  const range = toStoredRange(loan);
  // Pending requests starting by the loan's end; those ending before its start are kept.
  // `requirePendingCapacity` caps a tool's pending requests, so this read is bounded.
  const candidates = await ctx.db
    .query('borrowRequests')
    .withIndex('by_tool_status', (q) =>
      q.eq('toolId', loan.toolId).eq('state.status', 'pending').lte('startDate', range.endDate),
    )
    .collect();
  const overlapping = candidates.filter(
    (request) => request._id !== loan._id && request.endDate >= range.startDate,
  );
  await applySystemChange(ctx, {
    requests: overlapping,
    change: { status: 'declined', reason: 'overlap' },
    now,
  });
};

/**
 * Cancels, as `listing_removed`, every pending request on a removed tool and every approved
 * loan that has not started by `asOf`. A loan in progress stays until it is returned.
 */
export const cancelForRemovedListing = async (
  ctx: MutationCtx,
  { toolId, now, asOf }: Readonly<{ toolId: Id<'tools'>; now: number; asOf: IsoDate }>,
): Promise<void> => {
  // Bounded: `requirePendingCapacity` caps a tool's pending requests, and loans start within the
  // booking horizon and never overlap, so at most one starts on each day of it.
  const pending = await ctx.db
    .query('borrowRequests')
    .withIndex('by_tool_status', (q) => q.eq('toolId', toolId).eq('state.status', 'pending'))
    .collect();
  const notStarted = await ctx.db
    .query('borrowRequests')
    .withIndex('by_tool_status', (q) =>
      q.eq('toolId', toolId).eq('state.status', 'approved').gt('startDate', asOf),
    )
    .collect();
  await applySystemChange(ctx, {
    requests: [...pending, ...notStarted],
    change: { status: 'cancelled', reason: 'listing_removed' },
    now,
  });
};

/**
 * Schedules the check that marks a delivery failed (`lease_expired`) if it is still claimed when
 * its lease ends, so a send n8n never completes cannot look in progress forever.
 */
export const scheduleLeaseExpiry = (
  ctx: Pick<MutationCtx | ActionCtx, 'scheduler'>,
  { eventId, at }: Readonly<{ eventId: Id<'automationEvents'>; at: number }>,
) =>
  ctx.scheduler.runAt(at, internal.automation.recordFailure, {
    eventId,
    errorCode: 'lease_expired',
  });

/**
 * Schedules the release of a request notification's claim when its lease ends, so a send n8n
 * never completed goes back to the queue for Convex's next retry.
 */
export const scheduleClaimRelease = (
  ctx: Pick<MutationCtx, 'scheduler'>,
  { eventId, at }: Readonly<{ eventId: Id<'automationEvents'>; at: number }>,
) => ctx.scheduler.runAt(at, internal.automation.releaseExpiredClaim, { eventId });
