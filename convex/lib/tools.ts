import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { appError } from '../model/errors.ts';
import {
  deriveAvailability,
  blockedRange,
  type Availability,
  type DatedRequest,
} from '../model/requests.ts';
import { doRangesOverlap, parseIsoDate, type IsoDate } from '../model/time.ts';

/**
 * Approved loans read per tool. Loans on one tool cannot overlap, so this covers far more than
 * any real schedule; the oldest come first, so an overdue loan is never cut off.
 */
const APPROVED_LOANS_MAX = 50;

/** The tool if it is listed and the caller owns it. Anything else is NOT_FOUND, never FORBIDDEN. */
export const requireOwnListedTool = async (
  ctx: QueryCtx,
  { toolId, userId }: Readonly<{ toolId: Id<'tools'>; userId: Id<'users'> }>,
): Promise<Doc<'tools'>> => {
  const tool = await ctx.db.get('tools', toolId);
  if (tool?.ownerId !== userId || tool.listing.status !== 'listed') throw appError('NOT_FOUND');
  return tool;
};

/** The tool's approved, unreturned loans with their dates. */
export const listApprovedLoans = async (
  ctx: QueryCtx,
  toolId: Id<'tools'>,
): Promise<readonly DatedRequest[]> => {
  const loans = await ctx.db
    .query('borrowRequests')
    .withIndex('by_tool_status', (q) => q.eq('toolId', toolId).eq('state.status', 'approved'))
    .take(APPROVED_LOANS_MAX);
  return loans.flatMap(({ startDate, endDate, state }) => {
    const start = parseIsoDate(startDate);
    const end = parseIsoDate(endDate);
    // Dates are validated on write; a row that fails here is corrupt and must not look free.
    if (start === null || end === null) throw new Error('Stored loan has an invalid date');
    return [{ startDate: start, endDate: end, state }];
  });
};

/** The tool's availability on `asOf`. */
export const toolAvailability = async (
  ctx: QueryCtx,
  { tool, asOf }: Readonly<{ tool: Doc<'tools'>; asOf: IsoDate }>,
): Promise<Availability> =>
  deriveAvailability({
    listing: tool.listing,
    requests: await listApprovedLoans(ctx, tool._id),
    asOf,
  });

/** A client-supplied `asOf` date, or INVALID_INPUT. */
export const requireIsoDate = (value: string): IsoDate => {
  const date = parseIsoDate(value);
  if (date === null) throw appError('INVALID_INPUT');
  return date;
};

/**
 * Soft-deletes a listing so loan history stays intact. An owner cannot remove a tool while a
 * loan is in progress (LOAN_ACTIVE); an admin can, and the loan stays visible until returned.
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
    reason: 'owner_removed' | 'admin_removed';
    now: number;
    asOf: IsoDate;
  }>,
): Promise<void> => {
  if (reason === 'owner_removed') {
    const loans = await listApprovedLoans(ctx, tool._id);
    const today = { startDate: asOf, endDate: asOf };
    const inProgress = loans.some((loan) =>
      doRangesOverlap(blockedRange({ range: loan, asOf }), today),
    );
    if (inProgress) throw appError('LOAN_ACTIVE');
  }
  await ctx.db.patch('tools', tool._id, {
    listing: { status: 'removed', removedBy, removedAt: now, reason },
    updatedAt: now,
  });
};
