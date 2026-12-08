/**
 * The internal functions behind the signed n8n endpoints in http.ts. Every write is keyed for
 * idempotency inside one transaction, so a retried call never creates a second record.
 */
import { v, type Infer } from 'convex/values';
import type { Doc } from './_generated/dataModel';
import { internalMutation, internalQuery, type MutationCtx } from './_generated/server';
import { N8N_RATE_LIMITS, tryRateLimit } from './lib/rateLimits.ts';
import { isPushedNotice } from './model/notifications.ts';
import { scheduleClaimRelease, scheduleLeaseExpiry, toStoredRange } from './lib/requests.ts';
import { literals } from './schema.ts';
import { claimDelivery, completeDelivery, type Delivery } from './model/delivery.ts';
import { isOverdue, reminderKey } from './model/requests.ts';
import { daysBetween, parseIsoDate, toLocalDate } from './model/time.ts';
import { WORKFLOW_ERROR_CODES } from './model/webhooks.ts';

/** Overdue loans per page of the overdue list. */
const OVERDUE_PAGE_SIZE = 100;

/** Spends one unit of an endpoint's limit; false when it is used up. */
export const spendRateLimit = internalMutation({
  args: { name: literals(N8N_RATE_LIMITS) },
  returns: v.boolean(),
  handler: (ctx, { name }) => tryRateLimit(ctx, name),
});

const claimArgs = v.union(
  // Every notification Convex pushes to the webhook, request or lender notice. The wire value
  // predates lender notices and stays so the signed contract and imported workflows still match.
  v.object({ kind: v.literal('request_notification'), eventKey: v.string() }),
  v.object({ kind: v.literal('overdue_reminder'), requestId: v.string() }),
);

const decisionValidator = v.union(v.literal('proceed'), v.literal('skip'), v.literal('busy'));

const claimResultValidator = v.union(
  v.object({ status: v.literal('ok'), decision: decisionValidator, eventKey: v.string() }),
  v.object({ status: v.literal('not_found') }),
);

type ClaimResult = Infer<typeof claimResultValidator>;

const findByKey = (ctx: MutationCtx, idempotencyKey: string) =>
  ctx.db
    .query('automationEvents')
    .withIndex('by_key', (q) => q.eq('idempotencyKey', idempotencyKey))
    .unique();

/**
 * Applies `claimDelivery` to a stored row and saves the lease when it proceeds. A reminder that
 * failed earlier today can be claimed again, so a re-run after an outage still reminds the
 * borrower; Convex gives up on a request notification for good once it failed. When the lease
 * ends without a completion, a reminder is marked failed and a request notification goes back
 * to the queue: a pending retry claims it again, otherwise the lease-expiry check fails it.
 */
const claimRow = async (
  ctx: MutationCtx,
  { row, now }: Readonly<{ row: Doc<'automationEvents'>; now: number }>,
): Promise<ClaimResult> => {
  const isReminder = row.notice.kind === 'overdue_reminder';
  const delivery: Delivery =
    isReminder && row.delivery.status === 'failed'
      ? { status: 'queued', attempts: row.delivery.attempts }
      : row.delivery;
  const result = claimDelivery(delivery, { now });
  if (result.decision === 'proceed') {
    await ctx.db.patch('automationEvents', row._id, { delivery: result.delivery });
    const lease = { eventId: row._id, at: result.delivery.leaseUntil };
    if (isReminder) {
      await scheduleLeaseExpiry(ctx, lease);
    } else {
      await scheduleClaimRelease(ctx, lease);
    }
  }
  return { status: 'ok', decision: result.decision, eventKey: row.idempotencyKey };
};

/**
 * Claims a request notification by key, or today's overdue reminder for a loan, creating the
 * reminder's row on its first claim. A loan that is no longer overdue gets `skip`.
 */
export const claim = internalMutation({
  args: { body: claimArgs },
  returns: claimResultValidator,
  handler: async (ctx, { body }): Promise<ClaimResult> => {
    const now = Date.now();
    if (body.kind === 'request_notification') {
      const row = await findByKey(ctx, body.eventKey);
      return row !== null && isPushedNotice(row.notice)
        ? claimRow(ctx, { row, now })
        : { status: 'not_found' };
    }
    const requestId = ctx.db.normalizeId('borrowRequests', body.requestId);
    const request = requestId === null ? null : await ctx.db.get('borrowRequests', requestId);
    if (request === null) return { status: 'not_found' };
    const asOf = toLocalDate(now);
    const eventKey = reminderKey({ requestId: request._id, date: asOf });
    const loan = { ...toStoredRange(request), state: request.state };
    if (!isOverdue({ request: loan, asOf })) return { status: 'ok', decision: 'skip', eventKey };
    const row = await findByKey(ctx, eventKey);
    if (row !== null) return claimRow(ctx, { row, now });
    // The first claim of the day creates the reminder's row, already claimed by this run.
    const first = claimDelivery({ status: 'queued', attempts: 0 }, { now });
    if (first.decision !== 'proceed') throw new Error('A new delivery is always claimable');
    const eventId = await ctx.db.insert('automationEvents', {
      requestId: request._id,
      idempotencyKey: eventKey,
      notice: { kind: 'overdue_reminder', date: asOf },
      delivery: first.delivery,
    });
    await scheduleLeaseExpiry(ctx, { eventId, at: first.delivery.leaseUntil });
    return { status: 'ok', decision: 'proceed', eventKey };
  },
});

const completeResultValidator = v.union(
  v.object({ status: v.literal('delivered'), eventKey: v.string(), deliveredAt: v.number() }),
  v.object({ status: v.literal('not_found') }),
  v.object({ status: v.literal('not_claimed') }),
);

type CompleteResult = Infer<typeof completeResultValidator>;

/**
 * Records that n8n sent an event. Completing a delivered event again returns the same record;
 * an event no run claimed cannot be completed.
 */
export const complete = internalMutation({
  args: { eventKey: v.string() },
  returns: completeResultValidator,
  handler: async (ctx, { eventKey }): Promise<CompleteResult> => {
    const row = await findByKey(ctx, eventKey);
    if (row === null) return { status: 'not_found' };
    const result = completeDelivery(row.delivery, { now: Date.now() });
    if (result.outcome === 'not_claimed') return { status: 'not_claimed' };
    if (result.outcome === 'delivered') {
      await ctx.db.patch('automationEvents', row._id, { delivery: result.delivery });
    }
    return { status: 'delivered', eventKey, deliveredAt: result.delivery.deliveredAt };
  },
});

const overdueLoanValidator = v.object({
  requestId: v.id('borrowRequests'),
  borrower: v.object({ email: v.string(), firstName: v.string() }),
  toolName: v.string(),
  dueDate: v.string(),
  daysOverdue: v.number(),
});

/**
 * One page of loans overdue on `asOf`, by due date, with what a reminder needs. Loans whose
 * reminder for `asOf` was already delivered are left out, so a page can hold fewer than
 * OVERDUE_PAGE_SIZE loans while `nextCursor` still points at more.
 */
export const listOverdueLoans = internalQuery({
  args: { asOf: v.string(), cursor: v.union(v.string(), v.null()) },
  returns: v.object({
    asOf: v.string(),
    loans: v.array(overdueLoanValidator),
    nextCursor: v.union(v.string(), v.null()),
  }),
  handler: async (ctx, { asOf: asOfText, cursor }) => {
    const asOf = parseIsoDate(asOfText);
    if (asOf === null) throw new Error('listOverdueLoans needs a valid asOf date');
    const page = await ctx.db
      .query('borrowRequests')
      .withIndex('by_status_end', (q) => q.eq('state.status', 'approved').lt('endDate', asOf))
      .paginate({ cursor, numItems: OVERDUE_PAGE_SIZE });
    const loans = await Promise.all(
      page.page.map(async (loan) => {
        const reminder = await ctx.db
          .query('automationEvents')
          .withIndex('by_key', (q) =>
            q.eq('idempotencyKey', reminderKey({ requestId: loan._id, date: asOf })),
          )
          .unique();
        if (reminder?.delivery.status === 'delivered') return null;
        const [borrower, tool] = await Promise.all([
          ctx.db.get('users', loan.borrowerId),
          ctx.db.get('tools', loan.toolId),
        ]);
        // Rows are never hard-deleted; a missing one is corrupt data and must fail loudly.
        if (borrower === null || tool === null) throw new Error('Overdue loan has a missing row');
        return {
          requestId: loan._id,
          borrower: { email: borrower.email, firstName: borrower.firstName },
          toolName: tool.name,
          dueDate: loan.endDate,
          daysOverdue: daysBetween(toStoredRange(loan).endDate, asOf),
        };
      }),
    );
    return {
      asOf,
      loans: loans.filter((loan) => loan !== null),
      nextCursor: page.isDone ? null : page.continueCursor,
    };
  },
});

const failureArgs = {
  executionId: v.string(),
  workflowName: v.string(),
  failedNode: v.string(),
  errorCode: literals(WORKFLOW_ERROR_CODES),
};

/**
 * Records a failed n8n run once per execution id. The same report again is `duplicate`; a
 * different report for a recorded execution id is `conflict`.
 */
export const recordWorkflowFailure = internalMutation({
  args: failureArgs,
  returns: v.object({
    status: v.union(v.literal('recorded'), v.literal('duplicate'), v.literal('conflict')),
  }),
  handler: async (ctx, report) => {
    const existing = await ctx.db
      .query('workflowFailures')
      .withIndex('by_execution', (q) => q.eq('executionId', report.executionId))
      .unique();
    if (existing === null) {
      await ctx.db.insert('workflowFailures', { ...report, occurredAt: Date.now() });
      return { status: 'recorded' } as const;
    }
    const same =
      existing.workflowName === report.workflowName &&
      existing.failedNode === report.failedNode &&
      existing.errorCode === report.errorCode;
    return { status: same ? 'duplicate' : 'conflict' } as const;
  },
});
