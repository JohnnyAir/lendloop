import { paginationOptsValidator, paginationResultValidator } from 'convex/server';
import { v, type Infer } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { internalMutation, type QueryCtx } from './_generated/server';
import { categoryValidator, requestStateValidator } from './schema.ts';
import { requireRequestParty } from './lib/auth.ts';
import { userMutation, userQuery } from './lib/functions.ts';
import { clampPage } from './lib/paging.ts';
import { requireIsoDate } from './lib/time.ts';
import { enforceRateLimit } from './lib/rateLimits.ts';
import {
  applySystemChange,
  applyTransition,
  declineOverlapping,
  enqueueEvent,
  isRangeBooked,
  requirePendingCapacity,
  toStoredRange,
} from './lib/requests.ts';
import { appError } from './model/errors.ts';
import { blockedRange, canTransition, type Party, type RequestChange } from './model/requests.ts';
import { parseLoanRange, toLocalDate } from './model/time.ts';
import { parseRequestNote } from './model/validators.ts';

/** Pending requests the expiry job cancels per run before it schedules the next run. */
export const EXPIRY_BATCH_SIZE = 100;

/** Signed in: asks to borrow someone else's listed tool for a date range. Rate limited. */
export const create = userMutation({
  args: {
    toolId: v.id('tools'),
    startDate: v.string(),
    endDate: v.string(),
    note: v.optional(v.string()),
  },
  returns: v.id('borrowRequests'),
  handler: async (ctx, { toolId, startDate, endDate, note }) => {
    const now = Date.now();
    const asOf = toLocalDate(now);
    const parsedRange = parseLoanRange({ startDate, endDate, asOf });
    const parsedNote = parseRequestNote(note);
    if (!parsedRange.ok || !parsedNote.ok) throw appError('INVALID_INPUT');
    await enforceRateLimit(ctx, { name: 'createRequest', key: ctx.user._id });
    const tool = await ctx.db.get('tools', toolId);
    if (tool?.listing.status !== 'listed') throw appError('NOT_FOUND');
    if (tool.ownerId === ctx.user._id) throw appError('FORBIDDEN');
    const { range } = parsedRange;
    if (await isRangeBooked(ctx, { toolId, range, asOf })) throw appError('UNAVAILABLE');
    await requirePendingCapacity(ctx, { toolId, borrowerId: ctx.user._id });
    const requestId = await ctx.db.insert('borrowRequests', {
      toolId,
      ownerId: tool.ownerId,
      borrowerId: ctx.user._id,
      ...range,
      ...(parsedNote.value === undefined ? {} : { note: parsedNote.value }),
      state: { status: 'pending' },
    });
    await enqueueEvent(ctx, { requestId, event: { status: 'pending' } });
    return requestId;
  },
});

/**
 * Tool owner: approves a pending request whose start date has not passed and whose dates are
 * free, and declines the other pending requests that overlap it.
 */
export const approve = userMutation({
  args: { requestId: v.id('borrowRequests') },
  returns: v.null(),
  handler: async (ctx, { requestId }) => {
    const request = await requireRequestParty(ctx, {
      requestId,
      userId: ctx.user._id,
      party: 'owner',
    });
    const change = { status: 'approved' } as const;
    if (!canTransition({ from: request.state.status, change, actor: 'owner' })) {
      throw appError('CONFLICT');
    }
    const now = Date.now();
    const asOf = toLocalDate(now);
    const range = toStoredRange(request);
    if (range.startDate < asOf) throw appError('EXPIRED');
    if (await isRangeBooked(ctx, { toolId: request.toolId, range, asOf })) {
      throw appError('UNAVAILABLE');
    }
    await applyTransition(ctx, { request, change, actor: 'owner', now });
    await declineOverlapping(ctx, { loan: request, now });
    return null;
  },
});

/** A mutation in which one party to a request makes one change from the transition table. */
const partyChange = ({ party, change }: Readonly<{ party: Party; change: RequestChange }>) =>
  userMutation({
    args: { requestId: v.id('borrowRequests') },
    returns: v.null(),
    handler: async (ctx, { requestId }) => {
      const request = await requireRequestParty(ctx, { requestId, userId: ctx.user._id, party });
      await applyTransition(ctx, { request, change, actor: party, now: Date.now() });
      return null;
    },
  });

/** Tool owner: declines a pending request. */
export const decline = partyChange({
  party: 'owner',
  change: { status: 'declined', reason: 'owner' },
});

/** Borrower: withdraws a pending request. */
export const cancel = partyChange({
  party: 'borrower',
  change: { status: 'cancelled', reason: 'borrower' },
});

/** Tool owner: confirms an approved loan's tool is back. */
export const markReturned = partyChange({ party: 'owner', change: { status: 'returned' } });

const requestViewValidator = v.object({
  requestId: v.id('borrowRequests'),
  tool: v.object({ name: v.string(), category: categoryValidator }),
  startDate: v.string(),
  endDate: v.string(),
  note: v.optional(v.string()),
  state: requestStateValidator,
});

/** What a party sees of a request: the tool's name and category, never its owner's id. */
const toRequestView = async (
  ctx: QueryCtx,
  request: Doc<'borrowRequests'>,
): Promise<Infer<typeof requestViewValidator>> => {
  const tool = await ctx.db.get('tools', request.toolId);
  // Tools are soft-deleted only, so a missing tool means corrupt data.
  if (tool === null) throw new Error('Request tool not found');
  return {
    requestId: request._id,
    tool: { name: tool.name, category: tool.category },
    startDate: request.startDate,
    endDate: request.endDate,
    ...(request.note === undefined ? {} : { note: request.note }),
    state: request.state,
  };
};

/** The other party's first name: the only detail one party sees of the other. */
const firstNameOf = async (ctx: QueryCtx, userId: Id<'users'>) => {
  const user = await ctx.db.get('users', userId);
  // Users are never deleted, so a missing party means corrupt data.
  if (user === null) throw new Error('Request party not found');
  return { firstName: user.firstName };
};

const partyValidator = v.object({ firstName: v.string() });

/** Signed in: the caller's own requests as borrower, newest first, with the owner's first name. */
export const listMine = userQuery({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(
    v.object({ ...requestViewValidator.fields, owner: partyValidator }),
  ),
  handler: async (ctx, { paginationOpts }) => {
    const result = await ctx.db
      .query('borrowRequests')
      .withIndex('by_borrower', (q) => q.eq('borrowerId', ctx.user._id))
      .order('desc')
      .paginate(clampPage(paginationOpts));
    const page = await Promise.all(
      result.page.map(async (request) => ({
        ...(await toRequestView(ctx, request)),
        owner: await firstNameOf(ctx, request.ownerId),
      })),
    );
    return { ...result, page };
  },
});

/** Signed in: requests for the caller's tools, newest first, with the borrower's first name. */
export const listIncoming = userQuery({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(
    v.object({ ...requestViewValidator.fields, borrower: partyValidator }),
  ),
  handler: async (ctx, { paginationOpts }) => {
    const result = await ctx.db
      .query('borrowRequests')
      .withIndex('by_owner', (q) => q.eq('ownerId', ctx.user._id))
      .order('desc')
      .paginate(clampPage(paginationOpts));
    const page = await Promise.all(
      result.page.map(async (request) => ({
        ...(await toRequestView(ctx, request)),
        borrower: await firstNameOf(ctx, request.borrowerId),
      })),
    );
    return { ...result, page };
  },
});

const dateRangeValidator = v.object({ startDate: v.string(), endDate: v.string() });

/**
 * Signed in: the days a listed tool is booked from `asOf` on, so a borrower can pick free
 * dates. Dates only, never who borrows. Loans in progress are merged into one range from the
 * earliest started loan's start to the day the tool is due back, or `asOf` while it is overdue.
 * Approved loans never overlap and start within the booking horizon, so every read is bounded.
 */
export const bookedRanges = userQuery({
  args: { toolId: v.id('tools'), asOf: v.string() },
  returns: v.array(dateRangeValidator),
  handler: async (ctx, args) => {
    const asOf = requireIsoDate(args.asOf);
    const tool = await ctx.db.get('tools', args.toolId);
    if (tool?.listing.status !== 'listed') throw appError('NOT_FOUND');
    const approved = () =>
      ctx.db
        .query('borrowRequests')
        .withIndex('by_tool_status', (q) =>
          q.eq('toolId', tool._id).eq('state.status', 'approved').lte('startDate', asOf),
        );
    const earliestStarted = await approved().first();
    const latestStarted = await approved().order('desc').first();
    const upcoming = await ctx.db
      .query('borrowRequests')
      .withIndex('by_tool_status', (q) =>
        q.eq('toolId', tool._id).eq('state.status', 'approved').gt('startDate', asOf),
      )
      .collect();
    const started =
      earliestStarted === null || latestStarted === null
        ? []
        : [
            blockedRange({
              range: {
                startDate: toStoredRange(earliestStarted).startDate,
                endDate: toStoredRange(latestStarted).endDate,
              },
              asOf,
            }),
          ];
    return [...started, ...upcoming.map(toStoredRange)];
  },
});

/**
 * Cron: cancels, as `expired`, pending requests whose start date has passed. Works in batches
 * and schedules itself again while a full batch was found.
 */
export const expirePending = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const now = Date.now();
    const stale = await ctx.db
      .query('borrowRequests')
      .withIndex('by_status_start', (q) =>
        q.eq('state.status', 'pending').lt('startDate', toLocalDate(now)),
      )
      .take(EXPIRY_BATCH_SIZE);
    await applySystemChange(ctx, {
      requests: stale,
      change: { status: 'cancelled', reason: 'expired' },
      now,
    });
    if (stale.length === EXPIRY_BATCH_SIZE) {
      await ctx.scheduler.runAfter(0, internal.requests.expirePending, {});
    }
    return null;
  },
});
