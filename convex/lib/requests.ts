import { internal } from '../_generated/api';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { appError } from '../model/errors.ts';
import {
  doesLoanBlock,
  notificationKey,
  transition,
  type Actor,
  type RequestChange,
  type RequestEvent,
} from '../model/requests.ts';
import { parseIsoDate, type DateRange, type IsoDate } from '../model/time.ts';

/**
 * A stored request's dates. Dates are validated on write, so a row that fails here is corrupt
 * and must fail loudly rather than look free.
 */
export const toStoredRange = ({ startDate, endDate }: Doc<'borrowRequests'>): DateRange => {
  const start = parseIsoDate(startDate);
  const end = parseIsoDate(endDate);
  if (start === null || end === null) throw new Error('Stored request has an invalid date');
  return { startDate: start, endDate: end };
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
 * Adds the notification for a request entering a status to the outbox and schedules its
 * delivery, which runs once this mutation commits. A key that is already in the outbox adds
 * nothing, so a retried mutation cannot notify twice.
 */
export const enqueueEvent = async (
  ctx: MutationCtx,
  { requestId, event }: Readonly<{ requestId: Id<'borrowRequests'>; event: RequestEvent }>,
): Promise<void> => {
  const idempotencyKey = notificationKey({ requestId, event });
  const existing = await ctx.db
    .query('automationEvents')
    .withIndex('by_key', (q) => q.eq('idempotencyKey', idempotencyKey))
    .first();
  if (existing !== null) return;
  const eventId = await ctx.db.insert('automationEvents', {
    requestId,
    idempotencyKey,
    notice: { kind: 'request_notification', event },
    delivery: { status: 'queued', attempts: 0 },
  });
  await ctx.scheduler.runAfter(0, internal.automation.deliver, { eventId, attempt: 1 });
};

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
