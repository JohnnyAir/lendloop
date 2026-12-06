/** How long a claimed delivery is held before another run may claim it. */
export const LEASE_MS = 15 * 60_000;

/**
 * Waits before attempts 2 to 5 of a notification delivery: 1, 5, 15 and 30 minutes. Five
 * attempts in all, spread over longer than a lease, so a `busy` answer is retried after it ends.
 */
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000, 30 * 60_000] as const;

/** Error codes recorded on a failed delivery. Never an error body or anything personal. */
export const DELIVERY_ERROR_CODES = [
  'network_error',
  'http_4xx',
  'http_5xx',
  'http_unexpected',
  'rate_limited',
  'lease_expired',
  'config_missing',
  'data_missing',
] as const;

export type DeliveryErrorCode = (typeof DELIVERY_ERROR_CODES)[number];

export type Delivery =
  | Readonly<{ status: 'queued'; attempts: number }>
  | Readonly<{ status: 'claimed'; attempts: number; leaseUntil: number }>
  | Readonly<{ status: 'delivered'; attempts: number; deliveredAt: number }>
  | Readonly<{
      status: 'failed';
      attempts: number;
      failedAt: number;
      errorCode: DeliveryErrorCode;
    }>;

export type ClaimedDelivery = Extract<Delivery, { status: 'claimed' }>;

export type ClaimResult =
  | Readonly<{ decision: 'proceed'; delivery: ClaimedDelivery }>
  | Readonly<{ decision: 'busy' | 'skip' }>;

/** True while n8n's lease on a claimed delivery has not run out. */
const isLeaseLive = (delivery: ClaimedDelivery, now: number): boolean => delivery.leaseUntil > now;

/**
 * Claims a delivery for one send. `proceed` takes a lease; `busy` means another run holds a
 * live lease; `skip` means it was delivered, or Convex gave up on it.
 */
export const claimDelivery = (
  delivery: Delivery,
  { now }: Readonly<{ now: number }>,
): ClaimResult => {
  switch (delivery.status) {
    case 'queued':
      return { decision: 'proceed', delivery: claim(delivery.attempts, now) };
    case 'claimed':
      return isLeaseLive(delivery, now)
        ? { decision: 'busy' }
        : { decision: 'proceed', delivery: claim(delivery.attempts, now) };
    case 'delivered':
    case 'failed':
      return { decision: 'skip' };
  }
};

const claim = (attempts: number, now: number): ClaimedDelivery => ({
  status: 'claimed',
  attempts: attempts + 1,
  leaseUntil: now + LEASE_MS,
});

type DeliveredDelivery = Extract<Delivery, { status: 'delivered' }>;

export type CompleteResult =
  | Readonly<{ outcome: 'delivered' | 'already_delivered'; delivery: DeliveredDelivery }>
  | Readonly<{ outcome: 'not_claimed' }>;

/**
 * Records that a send happened. A failed or released delivery that n8n had claimed (attempts
 * above 0) still moves to delivered, because the send really happened; one no run ever claimed
 * cannot be completed.
 */
export const completeDelivery = (
  delivery: Delivery,
  { now }: Readonly<{ now: number }>,
): CompleteResult => {
  switch (delivery.status) {
    case 'claimed':
      return deliver(delivery.attempts, now);
    case 'failed':
    case 'queued':
      return delivery.attempts > 0 ? deliver(delivery.attempts, now) : { outcome: 'not_claimed' };
    case 'delivered':
      return { outcome: 'already_delivered', delivery };
  }
};

const deliver = (attempts: number, now: number): CompleteResult => ({
  outcome: 'delivered',
  delivery: { status: 'delivered', attempts, deliveredAt: now },
});

export type FailResult =
  | Readonly<{ outcome: 'failed'; delivery: Delivery }>
  | Readonly<{ outcome: 'lease_live'; leaseUntil: number }>
  | Readonly<{ outcome: 'unchanged' }>;

/**
 * Records that Convex gave up on a delivery. Applies only to a queued delivery or an expired
 * claim; a live claim reports when its lease ends, and a finished delivery is left alone.
 */
export const failDelivery = (
  delivery: Delivery,
  { now, errorCode }: Readonly<{ now: number; errorCode: DeliveryErrorCode }>,
): FailResult => {
  switch (delivery.status) {
    case 'queued':
      return { outcome: 'failed', delivery: fail(delivery.attempts, now, errorCode) };
    case 'claimed':
      return isLeaseLive(delivery, now)
        ? { outcome: 'lease_live', leaseUntil: delivery.leaseUntil }
        : { outcome: 'failed', delivery: fail(delivery.attempts, now, errorCode) };
    case 'delivered':
    case 'failed':
      return { outcome: 'unchanged' };
  }
};

const fail = (attempts: number, now: number, errorCode: DeliveryErrorCode): Delivery => ({
  status: 'failed',
  attempts,
  failedAt: now,
  errorCode,
});

export type ReleaseResult =
  Readonly<{ outcome: 'released'; delivery: Delivery }> | Readonly<{ outcome: 'unchanged' }>;

/**
 * Returns an expired claim to the queue, keeping its attempts: n8n never confirmed the send,
 * and Convex's own retries decide whether it is tried again or recorded as failed.
 */
export const releaseDelivery = (
  delivery: Delivery,
  { now }: Readonly<{ now: number }>,
): ReleaseResult =>
  delivery.status === 'claimed' && !isLeaseLive(delivery, now)
    ? { outcome: 'released', delivery: { status: 'queued', attempts: delivery.attempts } }
    : { outcome: 'unchanged' };

export type RetryDecision =
  Readonly<{ action: 'retry'; delayMs: number }> | Readonly<{ action: 'give_up' }>;

/** What to do after `attempt` (counted from 1) failed with a retryable error. */
export const nextRetryDelay = (attempt: number): RetryDecision => {
  const delayMs = RETRY_DELAYS_MS[attempt - 1];
  return delayMs === undefined ? { action: 'give_up' } : { action: 'retry', delayMs };
};

export type SendOutcome =
  | Readonly<{ kind: 'sent' }>
  | Readonly<{ kind: 'retryable'; errorCode: 'http_5xx' | 'rate_limited' | 'network_error' }>
  | Readonly<{ kind: 'permanent'; errorCode: 'http_4xx' | 'http_unexpected' }>;

/**
 * What a webhook response status means for a delivery. A 2xx means n8n sent the email; 429 and
 * 5xx are worth retrying; any other status, such as 401 on a bad signature, will not change.
 */
export const classifyResponse = (status: number): SendOutcome => {
  if (status >= 200 && status < 300) return { kind: 'sent' };
  if (status === 429) return { kind: 'retryable', errorCode: 'rate_limited' };
  if (status >= 500 && status < 600) return { kind: 'retryable', errorCode: 'http_5xx' };
  if (status >= 400 && status < 500) return { kind: 'permanent', errorCode: 'http_4xx' };
  return { kind: 'permanent', errorCode: 'http_unexpected' };
};
