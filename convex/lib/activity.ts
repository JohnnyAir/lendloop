import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { literals, requestEventValidator } from '../schema.ts';
import { toActivity, type Activity } from '../model/activity.ts';

/** The most activity rows one request's timeline shows, newest first. */
export const ACTIVITY_LIMIT = 20;

export const activityValidator = v.object({
  activityId: v.id('automationEvents'),
  notice: v.union(
    v.object({
      kind: v.literal('request_notification'),
      event: requestEventValidator,
      recipient: literals(['owner', 'borrower']),
    }),
    v.object({ kind: v.literal('overdue_reminder'), date: v.string() }),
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

/** A request's notifications and reminders, newest first, at most ACTIVITY_LIMIT. */
export const listActivity = async (
  ctx: QueryCtx,
  requestId: Id<'borrowRequests'>,
): Promise<readonly Activity<Id<'automationEvents'>>[]> =>
  (await byRequest(ctx, requestId).take(ACTIVITY_LIMIT)).map(toActivity);
