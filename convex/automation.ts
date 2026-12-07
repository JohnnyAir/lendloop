/**
 * Delivers request notifications from the outbox to n8n. Each queued `automationEvents` row is
 * POSTed, signed, to the n8n webhook; n8n claims, sends and completes it through the signed
 * HTTP endpoints. Transient failures are retried with backoff, and every row reaches a
 * terminal state: delivered by n8n, or failed with an error code here.
 */
import { v, type Infer } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import {
  internalAction,
  internalMutation,
  internalQuery,
  type QueryCtx,
} from './_generated/server';
import { readSecret, readWebhookUrl } from './env.ts';
import { requestOf, scheduleLeaseExpiry } from './lib/requests.ts';
import { literals } from './schema.ts';
import {
  classifyResponse,
  DELIVERY_ERROR_CODES,
  failDelivery,
  LEASE_MS,
  nextRetryDelay,
  releaseDelivery,
  type DeliveryErrorCode,
  type SendOutcome,
} from './model/delivery.ts';
import {
  buildListingRemovedPayload,
  buildNotificationPayload,
  buildTrustedLenderPayload,
  isPushedNotice,
  REQUEST_NOTIFICATION_TYPES,
  TRUSTED_LENDER_TYPES,
  type NotificationPayload,
} from './model/notifications.ts';
import { CANCEL_REASONS, DECLINE_REASONS, selectRecipient } from './model/requests.ts';
import { SIGNATURE_HEADER, signRequest, TIMESTAMP_HEADER } from './model/signing.ts';

/**
 * How long one webhook call may take, including n8n sending the email before it replies. A run
 * with retries can take longer; the delivery lease (LEASE_MS), not this timeout, keeps a retry
 * from sending twice.
 */
const WEBHOOK_TIMEOUT_MS = 30_000;

const recipientValidator = v.object({ email: v.string(), firstName: v.string() });

/** Mirrors `NotificationPayload` in model/notifications.ts. */
export const payloadValidator = v.union(
  v.object({
    eventKey: v.string(),
    type: literals(REQUEST_NOTIFICATION_TYPES),
    reason: v.optional(literals([...DECLINE_REASONS, ...CANCEL_REASONS])),
    recipient: recipientValidator,
    tool: v.object({ name: v.string() }),
    dates: v.object({ start: v.string(), end: v.string() }),
  }),
  v.object({
    eventKey: v.string(),
    type: v.literal('listing.removed'),
    recipient: recipientValidator,
    tool: v.object({ name: v.string() }),
  }),
  v.object({
    eventKey: v.string(),
    type: literals(TRUSTED_LENDER_TYPES),
    recipient: recipientValidator,
  }),
);

const loadedValidator = v.union(
  v.object({ status: v.literal('finished') }),
  v.object({ status: v.literal('data_missing') }),
  v.object({ status: v.literal('ready'), payload: payloadValidator }),
);

type Loaded = Infer<typeof loadedValidator>;

type LenderNotice = Extract<
  Doc<'automationEvents'>['notice'],
  { kind: 'listing_removed' | 'trusted_lender_changed' }
>;

/** The payload for a lender notice, read from the tool or user it names. */
const loadLenderNotice = async (
  ctx: QueryCtx,
  { notice, eventKey }: Readonly<{ notice: LenderNotice; eventKey: string }>,
): Promise<Loaded> => {
  if (notice.kind === 'trusted_lender_changed') {
    const user = await ctx.db.get('users', notice.userId);
    if (user === null) return { status: 'data_missing' };
    return {
      status: 'ready',
      payload: buildTrustedLenderPayload({ eventKey, recipient: user, trusted: notice.trusted }),
    };
  }
  const tool = await ctx.db.get('tools', notice.toolId);
  if (tool === null) return { status: 'data_missing' };
  const owner = await ctx.db.get('users', tool.ownerId);
  if (owner === null) return { status: 'data_missing' };
  return {
    status: 'ready',
    payload: buildListingRemovedPayload({ eventKey, recipient: owner, toolName: tool.name }),
  };
};

/**
 * The payload for a queued or claimed notification. `finished` when it was delivered, Convex
 * gave up, or the row is a reminder; `data_missing` when a row it needs is gone, which nothing
 * in the app does (rows are never hard-deleted).
 */
export const loadNotification = internalQuery({
  args: { eventId: v.id('automationEvents') },
  returns: loadedValidator,
  handler: async (ctx, { eventId }): Promise<Loaded> => {
    const row = await ctx.db.get('automationEvents', eventId);
    if (row === null) return { status: 'data_missing' };
    const { status } = row.delivery;
    if (status === 'delivered' || status === 'failed') return { status: 'finished' };
    const { notice } = row;
    if (notice.kind === 'overdue_reminder') return { status: 'finished' };
    if (notice.kind !== 'request_notification') {
      return loadLenderNotice(ctx, { notice, eventKey: row.idempotencyKey });
    }
    const request = await requestOf(ctx, row);
    if (request === null) return { status: 'data_missing' };
    const { event } = notice;
    const recipientId = selectRecipient(event) === 'owner' ? request.ownerId : request.borrowerId;
    const [tool, recipient] = await Promise.all([
      ctx.db.get('tools', request.toolId),
      ctx.db.get('users', recipientId),
    ]);
    if (tool === null || recipient === null) return { status: 'data_missing' };
    return {
      status: 'ready',
      payload: buildNotificationPayload({
        eventKey: row.idempotencyKey,
        event,
        recipient,
        toolName: tool.name,
        startDate: request.startDate,
        endDate: request.endDate,
      }),
    };
  },
});

/**
 * Returns a pushed notification to the queue when n8n's claim expires without a completion,
 * so it never looks in progress. A pending retry claims it again; otherwise the lease-expiry
 * check scheduled by deliver records it as failed. A late completion still marks it delivered.
 */
export const releaseExpiredClaim = internalMutation({
  args: { eventId: v.id('automationEvents') },
  returns: v.null(),
  handler: async (ctx, { eventId }) => {
    const row = await ctx.db.get('automationEvents', eventId);
    if (row === null || !isPushedNotice(row.notice)) return null;
    const result = releaseDelivery(row.delivery, { now: Date.now() });
    if (result.outcome === 'released') {
      await ctx.db.patch('automationEvents', eventId, { delivery: result.delivery });
    }
    return null;
  },
});

/**
 * Records that Convex gave up on a delivery. A row n8n holds a live lease on is left claimed,
 * and checked again when the lease ends, so a send in progress is never marked failed.
 */
export const recordFailure = internalMutation({
  args: { eventId: v.id('automationEvents'), errorCode: literals(DELIVERY_ERROR_CODES) },
  returns: v.null(),
  handler: async (ctx, { eventId, errorCode }) => {
    const row = await ctx.db.get('automationEvents', eventId);
    if (row === null) return null;
    const result = failDelivery(row.delivery, { now: Date.now(), errorCode });
    switch (result.outcome) {
      case 'failed':
        await ctx.db.patch('automationEvents', eventId, { delivery: result.delivery });
        return null;
      case 'lease_live':
        // If n8n never completes, the lease running out means the send did not finish.
        await scheduleLeaseExpiry(ctx, { eventId, at: result.leaseUntil });
        return null;
      case 'unchanged':
        return null;
    }
  },
});

type WebhookConfig = Readonly<{ url: URL; secret: string }>;

type ConfigResult =
  Readonly<{ status: 'ok'; config: WebhookConfig }> | Readonly<{ status: 'config_missing' }>;

/** The webhook URL and signing secret, or `config_missing` when either is missing or invalid. */
const readWebhookConfig = (): ConfigResult => {
  try {
    return {
      status: 'ok',
      config: { url: readWebhookUrl(), secret: readSecret('N8N_WEBHOOK_SECRET') },
    };
  } catch (error) {
    // The message names the variable, never its value.
    console.error('Notification delivery is not configured:', String(error));
    return { status: 'config_missing' };
  }
};

/** POSTs the signed payload to n8n and classifies the answer. Never throws. */
const postNotification = async (
  { url, secret }: WebhookConfig,
  payload: NotificationPayload,
): Promise<SendOutcome> => {
  const body = JSON.stringify(payload);
  const { timestamp, signature } = await signRequest({
    secret,
    now: Date.now(),
    method: 'POST',
    path: url.pathname,
    body,
  });
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, WEBHOOK_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [TIMESTAMP_HEADER]: timestamp,
        [SIGNATURE_HEADER]: signature,
      },
      body,
      // A redirect would resend the signed payload, with the recipient's email, elsewhere.
      redirect: 'manual',
      signal: controller.signal,
    });
    // Only the status matters; the body is never read, so it cannot reach a log.
    await response.body?.cancel().catch(() => undefined);
    return classifyResponse(response.status);
  } catch {
    return { kind: 'retryable', errorCode: 'network_error' };
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Sends one notification to n8n. A 2xx means n8n sent it and completes the row itself; if it
 * has not by the end of a lease, the row fails as `lease_expired`. A 429, 5xx or network error
 * is retried with backoff (`nextRetryDelay`); anything else fails at once. A missing webhook
 * URL or secret fails closed with `config_missing`.
 */
export const deliver = internalAction({
  args: { eventId: v.id('automationEvents'), attempt: v.number() },
  returns: v.null(),
  handler: async (ctx, { eventId, attempt }) => {
    const fail = (errorCode: DeliveryErrorCode) =>
      ctx.runMutation(internal.automation.recordFailure, { eventId, errorCode });
    const loaded: Loaded = await ctx.runQuery(internal.automation.loadNotification, { eventId });
    switch (loaded.status) {
      case 'finished':
        return null;
      case 'data_missing':
        await fail('data_missing');
        return null;
      case 'ready':
        break;
    }
    const config = readWebhookConfig();
    if (config.status === 'config_missing') {
      await fail('config_missing');
      return null;
    }
    const outcome = await postNotification(config.config, loaded.payload);
    switch (outcome.kind) {
      case 'sent':
        // n8n completes before it answers; this only catches an answer without a completion.
        await scheduleLeaseExpiry(ctx, { eventId, at: Date.now() + LEASE_MS });
        return null;
      case 'permanent':
        await fail(outcome.errorCode);
        return null;
      case 'retryable': {
        const next = nextRetryDelay(attempt);
        // Ids and codes only: never the payload, the URL or the response.
        console.warn('Notification delivery attempt failed', {
          eventId,
          attempt,
          errorCode: outcome.errorCode,
        });
        if (next.action === 'give_up') {
          await fail(outcome.errorCode);
          return null;
        }
        await ctx.scheduler.runAfter(next.delayMs, internal.automation.deliver, {
          eventId,
          attempt: attempt + 1,
        });
        return null;
      }
    }
  },
});
