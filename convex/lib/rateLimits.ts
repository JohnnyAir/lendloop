import { defineRateLimits } from 'convex-helpers/server/rateLimit';
import type { MutationCtx } from '../_generated/server';
import { appError } from '../model/errors.ts';

const HOUR = 60 * 60 * 1000;

const RATE_LIMITS = {
  createTool: { kind: 'token bucket', rate: 20, period: HOUR, capacity: 20 },
  createRequest: { kind: 'token bucket', rate: 10, period: HOUR, capacity: 10 },
} as const;

const { rateLimit } = defineRateLimits(RATE_LIMITS);

type RateLimitName = keyof typeof RATE_LIMITS;

/** Spends one unit of a per-key limit, or throws RATE_LIMITED without spending anything. */
export const enforceRateLimit = async (
  ctx: MutationCtx,
  { name, key }: Readonly<{ name: RateLimitName; key: string }>,
): Promise<void> => {
  const { ok } = await rateLimit(ctx, { name, key });
  if (!ok) throw appError('RATE_LIMITED');
};
