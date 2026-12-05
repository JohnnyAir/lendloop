import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { appError } from '../model/errors.ts';
import {
  deriveAvailability,
  type Availability,
  type DatedRequest,
  type RemovalReason,
} from '../model/requests.ts';
import type { IsoDate } from '../model/time.ts';
import { cancelForRemovedListing, toStoredRange } from './requests.ts';

/**
 * The tool's earliest-starting approved, unreturned loan that has started by `asOf`, if any.
 * Approved loans never overlap, so the earliest start also has the earliest end: if any
 * started loan is overdue, this one is. Reading one row keeps the cost fixed however many
 * loans an owner leaves unreturned.
 */
const findEarliestStartedLoan = async (
  ctx: QueryCtx,
  { toolId, asOf }: Readonly<{ toolId: Id<'tools'>; asOf: IsoDate }>,
): Promise<DatedRequest | null> => {
  const loan = await ctx.db
    .query('borrowRequests')
    .withIndex('by_tool_status', (q) =>
      q.eq('toolId', toolId).eq('state.status', 'approved').lte('startDate', asOf),
    )
    .first();
  return loan === null ? null : { ...toStoredRange(loan), state: loan.state };
};

/** The tool's availability on `asOf`. */
export const toolAvailability = async (
  ctx: QueryCtx,
  { tool, asOf }: Readonly<{ tool: Doc<'tools'>; asOf: IsoDate }>,
): Promise<Availability> => {
  const loan = await findEarliestStartedLoan(ctx, { toolId: tool._id, asOf });
  return deriveAvailability({ listing: tool.listing, requests: loan === null ? [] : [loan], asOf });
};

/**
 * Soft-deletes a listing so loan history stays intact, and cancels its pending requests and
 * not-yet-started loans. An owner cannot remove a tool that is on loan or overdue
 * (LOAN_ACTIVE); an admin can, and the loan stays visible until returned.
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
  await cancelForRemovedListing(ctx, { toolId: tool._id, now, asOf });
};
