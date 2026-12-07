import { v, type Infer } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { literals, requestEventValidator } from '../schema.ts';
import { toActivity, type Activity } from '../model/activity.ts';

/** The most activity rows one request's timeline shows, newest first. */
export const ACTIVITY_LIMIT = 20;

/** What a party sees of an automation row; mirrors `Activity` in model/activity.ts. */
export const activityValidator = v.object({
  activityId: v.id('automationEvents'),
  notice: v.union(
    v.object({
      kind: v.literal('request_notification'),
      event: requestEventValidator,
      recipient: literals(['owner', 'borrower']),
    }),
    v.object({ kind: v.literal('overdue_reminder'), date: v.string() }),
    v.object({ kind: v.literal('listing_removed') }),
    v.object({ kind: v.literal('trusted_lender_changed'), trusted: v.boolean() }),
  ),
  delivery: v.union(
    v.object({ status: v.literal('queued'), at: v.number() }),
    v.object({ status: v.literal('claimed'), at: v.number(), leaseUntil: v.number() }),
    v.object({ status: v.literal('delivered'), at: v.number() }),
    v.object({ status: v.literal('failed'), at: v.number() }),
  ),
});

const byRequest = (ctx: QueryCtx, requestId: Id<'borrowRequests'>) =>
  ctx.db
    .query('automationEvents')
    .withIndex('by_request', (q) => q.eq('requestId', requestId))
    .order('desc');

/** A request's latest notification or reminder, or null before its first one. */
export const latestActivity = async (
  ctx: QueryCtx,
  requestId: Id<'borrowRequests'>,
): Promise<Activity<Id<'automationEvents'>> | null> => {
  const row = await byRequest(ctx, requestId).first();
  return row === null ? null : toActivity(row);
};

export const activityPageValidator = v.object({
  entries: v.array(activityValidator),
  truncated: v.boolean(),
});

/**
 * A request's notifications and reminders, newest first, at most ACTIVITY_LIMIT. `truncated`
 * says older rows exist, so a reader is never shown part of the history as all of it.
 */
export const listActivity = async (
  ctx: QueryCtx,
  requestId: Id<'borrowRequests'>,
): Promise<Infer<typeof activityPageValidator>> => {
  const rows = await byRequest(ctx, requestId).take(ACTIVITY_LIMIT + 1);
  return {
    entries: rows.slice(0, ACTIVITY_LIMIT).map(toActivity),
    truncated: rows.length > ACTIVITY_LIMIT,
  };
};
