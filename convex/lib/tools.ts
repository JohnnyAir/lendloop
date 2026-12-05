import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { appError } from '../model/errors.ts';
import {
  deriveAvailability,
  type Availability,
  type DatedRequest,
  type RemovalReason,
} from '../model/requests.ts';
import { parseIsoDate, type IsoDate } from '../model/time.ts';

/**
 * Approved loans on one tool never overlap, and an unreturned loan blocks every day from its
 * start until it is returned, so at most one started loan can exist. A few more are read so a
 * broken invariant fails loudly instead of hiding a loan.
 */
const STARTED_LOANS_MAX = 10;

/**
 * The tool's approved, unreturned loans that have started by `asOf`. Loans that start later
 * cannot affect availability on `asOf`.
 */
const listStartedLoans = async (
  ctx: QueryCtx,
  { toolId, asOf }: Readonly<{ toolId: Id<'tools'>; asOf: IsoDate }>,
): Promise<readonly DatedRequest[]> => {
  const loans = await ctx.db
    .query('borrowRequests')
    .withIndex('by_tool_status', (q) =>
      q.eq('toolId', toolId).eq('state.status', 'approved').lte('startDate', asOf),
    )
    .take(STARTED_LOANS_MAX + 1);
  if (loans.length > STARTED_LOANS_MAX) throw new Error('Too many started loans on one tool');
  return loans.map(({ startDate, endDate, state }) => {
    const start = parseIsoDate(startDate);
    const end = parseIsoDate(endDate);
    // Dates are validated on write; a row that fails here is corrupt and must not look free.
    if (start === null || end === null) throw new Error('Stored loan has an invalid date');
    return { startDate: start, endDate: end, state };
  });
};

/** The tool's availability on `asOf`. */
export const toolAvailability = async (
  ctx: QueryCtx,
  { tool, asOf }: Readonly<{ tool: Doc<'tools'>; asOf: IsoDate }>,
): Promise<Availability> =>
  deriveAvailability({
    listing: tool.listing,
    requests: await listStartedLoans(ctx, { toolId: tool._id, asOf }),
    asOf,
  });

/**
 * Soft-deletes a listing so loan history stays intact. An owner cannot remove a tool that is
 * on loan or overdue (LOAN_ACTIVE); an admin can, and the loan stays visible until returned.
 */
export const removeListing = async (
  ctx: MutationCtx,
  {
    tool,
    removedBy,
    reason,
    now,
    asOf,
  }: Readonly<{
    tool: Doc<'tools'>;
    removedBy: Id<'users'>;
    reason: RemovalReason;
    now: number;
    asOf: IsoDate;
  }>,
): Promise<void> => {
  if (reason === 'owner_removed' && (await toolAvailability(ctx, { tool, asOf })) !== 'available') {
    throw appError('LOAN_ACTIVE');
  }
  await ctx.db.patch('tools', tool._id, {
    listing: { status: 'removed', removedBy, removedAt: now, reason },
    updatedAt: now,
  });
};
