import { paginationOptsValidator, paginationResultValidator } from 'convex/server';
import { v, type Infer } from 'convex/values';
import { internalMutation, type QueryCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { literals, roleValidator } from './schema.ts';
import { activityValidator } from './lib/activity.ts';
import { adminMutation, adminQuery } from './lib/functions.ts';
import { clampPage } from './lib/paging.ts';
import { firstNameOf } from './lib/users.ts';
import { toStoredRange } from './lib/requests.ts';
import { requireIsoDate } from './lib/time.ts';
import { removeListing } from './lib/tools.ts';
import { toActivity } from './model/activity.ts';
import { DELIVERY_ERROR_CODES, type Delivery } from './model/delivery.ts';
import { appError } from './model/errors.ts';
import { LOAN_PHASES, LOAN_STATUSES, loanPhase } from './model/requests.ts';
import { toLocalDate, type IsoDate } from './model/time.ts';
import { isTrustedLender, parseEmail } from './model/users.ts';
import { WORKFLOW_ERROR_CODES } from './model/webhooks.ts';

/**
 * Sets a user's role. Internal only: an operator runs it from the CLI or dashboard
 * (`npx convex run admin:setRole '{"email":"…","role":"admin"}'`). No public function can
 * change a role.
 */
export const setRole = internalMutation({
  args: { email: v.string(), role: roleValidator },
  returns: v.null(),
  handler: async (ctx, { email, role }) => {
    const normalised = parseEmail(email);
    if (normalised === null) throw appError('INVALID_INPUT');
    // Two rows can share an email (an account deleted and re-created in Clerk). Refuse rather
    // than guess which one the operator means; the stale row must be removed first.
    const [user, other] = await ctx.db
      .query('users')
      .withIndex('by_email', (q) => q.eq('email', normalised))
      .take(2);
    if (user === undefined) throw appError('NOT_FOUND');
    if (other !== undefined) throw appError('CONFLICT');
    await ctx.db.patch('users', user._id, { role });
    console.info(JSON.stringify({ event: 'role_changed', userId: user._id, role }));
    return null;
  },
});

/**
 * Admin: removes any listed tool, recording `admin_removed`. Runs the same cascade as an
 * owner's removal, but is allowed while the tool is on loan; that loan stays until returned.
 */
export const removeTool = adminMutation({
  args: { toolId: v.id('tools') },
  returns: v.null(),
  handler: async (ctx, { toolId }) => {
    const tool = await ctx.db.get('tools', toolId);
    if (tool?.listing.status !== 'listed') throw appError('NOT_FOUND');
    const now = Date.now();
    await removeListing(ctx, {
      tool,
      removedBy: ctx.user._id,
      reason: 'admin_removed',
      now,
      asOf: toLocalDate(now),
    });
    console.info(
      JSON.stringify({ event: 'listing_removed_by_admin', toolId, adminId: ctx.user._id }),
    );
    return null;
  },
});

/** The status of a loan's latest notification or reminder, or `none` when it has none yet. */
const LAST_DELIVERY_STATUSES = [
  'none',
  'queued',
  'claimed',
  'delivered',
  'failed',
] as const satisfies readonly (Delivery['status'] | 'none')[];

const adminLoanValidator = v.object({
  requestId: v.id('borrowRequests'),
  tool: v.object({ name: v.string() }),
  owner: v.object({ firstName: v.string() }),
  borrower: v.object({ firstName: v.string() }),
  startDate: v.string(),
  endDate: v.string(),
  phase: literals(LOAN_PHASES),
  lastDeliveryStatus: literals(LAST_DELIVERY_STATUSES),
});

const lastDeliveryStatus = async (
  ctx: QueryCtx,
  requestId: Id<'borrowRequests'>,
): Promise<Infer<typeof adminLoanValidator>['lastDeliveryStatus']> => {
  const latest = await ctx.db
    .query('automationEvents')
    .withIndex('by_request', (q) => q.eq('requestId', requestId))
    .order('desc')
    .first();
  return latest?.delivery.status ?? 'none';
};

/** What an admin sees of a loan: names and dates only, never ids of users or an email. */
const toAdminLoan = async (
  ctx: QueryCtx,
  { loan, asOf }: Readonly<{ loan: Doc<'borrowRequests'>; asOf: IsoDate }>,
): Promise<Infer<typeof adminLoanValidator>> => {
  const phase = loanPhase({ request: { ...toStoredRange(loan), state: loan.state }, asOf });
  // The index range holds only approved or returned rows, which always have a phase.
  if (phase === null) throw new Error('Listed loan is not a loan');
  const tool = await ctx.db.get('tools', loan.toolId);
  // Tools are soft-deleted only, so a missing tool means corrupt data.
  if (tool === null) throw new Error('Loan tool not found');
  return {
    requestId: loan._id,
    tool: { name: tool.name },
    owner: await firstNameOf(ctx, loan.ownerId),
    borrower: await firstNameOf(ctx, loan.borrowerId),
    startDate: loan.startDate,
    endDate: loan.endDate,
    phase,
    lastDeliveryStatus: await lastDeliveryStatus(ctx, loan._id),
  };
};

/**
 * Admin: every loan in one status, each with its phase on `asOf`. Current loans come
 * soonest-due first, so overdue ones lead; returned loans come latest-ended first.
 */
export const listLoans = adminQuery({
  args: {
    status: literals(LOAN_STATUSES),
    asOf: v.string(),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(adminLoanValidator),
  handler: async (ctx, { status, paginationOpts, ...args }) => {
    const asOf = requireIsoDate(args.asOf);
    const result = await ctx.db
      .query('borrowRequests')
      .withIndex('by_status_end', (q) => q.eq('state.status', status))
      .order(status === 'approved' ? 'asc' : 'desc')
      .paginate(clampPage(paginationOpts));
    const page = await Promise.all(result.page.map((loan) => toAdminLoan(ctx, { loan, asOf })));
    return { ...result, page };
  },
});

/** Admin: every user's first name, role and Trusted Lender mark, newest first. No email. */
export const listUsers = adminQuery({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(
    v.object({
      userId: v.id('users'),
      firstName: v.string(),
      role: roleValidator,
      isTrustedLender: v.boolean(),
    }),
  ),
  handler: async (ctx, { paginationOpts }) => {
    const result = await ctx.db.query('users').order('desc').paginate(clampPage(paginationOpts));
    return {
      ...result,
      page: result.page.map((user) => ({
        userId: user._id,
        firstName: user.firstName,
        role: user.role,
        isTrustedLender: isTrustedLender(user),
      })),
    };
  },
});

/**
 * Admin: marks a user a Trusted Lender, or clears the mark. Setting a mark that is already
 * set keeps who set it and when, so a repeated call changes nothing.
 */
export const setTrustedLender = adminMutation({
  args: { userId: v.id('users'), trusted: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { userId, trusted }) => {
    const user = await ctx.db.get('users', userId);
    if (user === null) throw appError('NOT_FOUND');
    if (isTrustedLender(user) === trusted) return null;
    await ctx.db.patch('users', userId, {
      trustedLender: trusted ? { markedBy: ctx.user._id, markedAt: Date.now() } : undefined,
    });
    console.info(
      JSON.stringify({ event: 'trusted_lender_changed', userId, trusted, adminId: ctx.user._id }),
    );
    return null;
  },
});

/**
 * Admin: notifications and reminders Convex gave up on (`failed`), or that n8n claimed and has
 * not confirmed yet (`claimed`; unconfirmed once the lease ends), newest first. Error codes and
 * attempt counts only: no payload, email or key.
 */
export const listAutomationFailures = adminQuery({
  args: {
    status: v.union(v.literal('failed'), v.literal('claimed')),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(
    v.object({
      requestId: v.id('borrowRequests'),
      tool: v.object({ name: v.string() }),
      activity: activityValidator,
      attempts: v.number(),
      errorCode: v.optional(literals(DELIVERY_ERROR_CODES)),
    }),
  ),
  handler: async (ctx, { status, paginationOpts }) => {
    const result = await ctx.db
      .query('automationEvents')
      .withIndex('by_delivery_status', (q) => q.eq('delivery.status', status))
      .order('desc')
      .paginate(clampPage(paginationOpts));
    const page = await Promise.all(
      result.page.map(async (row) => {
        const request = await ctx.db.get('borrowRequests', row.requestId);
        // Requests are never deleted, so a missing one means corrupt data.
        if (request === null) throw new Error('Automation request not found');
        const tool = await ctx.db.get('tools', request.toolId);
        if (tool === null) throw new Error('Automation tool not found');
        return {
          requestId: row.requestId,
          tool: { name: tool.name },
          activity: toActivity(row),
          attempts: row.delivery.attempts,
          ...(row.delivery.status === 'failed' ? { errorCode: row.delivery.errorCode } : {}),
        };
      }),
    );
    return { ...result, page };
  },
});

/** Admin: failed n8n runs reported by the error workflow, newest first. Codes and names only. */
export const listWorkflowFailures = adminQuery({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(
    v.object({
      failureId: v.id('workflowFailures'),
      executionId: v.string(),
      workflowName: v.string(),
      failedNode: v.string(),
      errorCode: literals(WORKFLOW_ERROR_CODES),
      occurredAt: v.number(),
    }),
  ),
  handler: async (ctx, { paginationOpts }) => {
    const result = await ctx.db
      .query('workflowFailures')
      .order('desc')
      .paginate(clampPage(paginationOpts));
    return {
      ...result,
      page: result.page.map(
        ({ _id, executionId, workflowName, failedNode, errorCode, occurredAt }) => ({
          failureId: _id,
          executionId,
          workflowName,
          failedNode,
          errorCode,
          occurredAt,
        }),
      ),
    };
  },
});
