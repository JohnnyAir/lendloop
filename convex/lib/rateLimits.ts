import { defineRateLimits } from 'convex-helpers/server/rateLimit';
import type { MutationCtx } from '../_generated/server';
import { appError } from '../model/errors.ts';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

const RATE_LIMITS = {
  createTool: { kind: 'token bucket', rate: 20, period: HOUR, capacity: 20 },
  createRequest: { kind: 'token bucket', rate: 10, period: HOUR, capacity: 10 },
  // Signed n8n calls only, per endpoint: unsigned traffic is rejected before it spends any.
  n8nClaim: { kind: 'token bucket', rate: 1000, period: MINUTE, capacity: 1000 },
  n8nComplete: { kind: 'token bucket', rate: 1000, period: MINUTE, capacity: 1000 },
  n8nOverdueLoans: { kind: 'token bucket', rate: 60, period: MINUTE, capacity: 60 },
  n8nWorkflowFailures: { kind: 'token bucket', rate: 60, period: MINUTE, capacity: 60 },
} as const;

const { rateLimit } = defineRateLimits(RATE_LIMITS);

type RateLimitName = keyof typeof RATE_LIMITS;

/** The per-endpoint limits of the signed n8n endpoints. */
export const N8N_RATE_LIMITS = [
  'n8nClaim',
  'n8nComplete',
  'n8nOverdueLoans',
  'n8nWorkflowFailures',
] as const satisfies readonly RateLimitName[];

/** Spends one unit of a per-key limit, or throws RATE_LIMITED without spending anything. */
export const enforceRateLimit = async (
  ctx: MutationCtx,
  { name, key }: Readonly<{ name: RateLimitName; key: string }>,
): Promise<void> => {
  const { ok } = await rateLimit(ctx, { name, key });
  if (!ok) throw appError('RATE_LIMITED');
};

/** Spends one unit of a global limit and reports whether it was available. */
export const tryRateLimit = async (ctx: MutationCtx, name: RateLimitName): Promise<boolean> => {
  const { ok } = await rateLimit(ctx, { name });
  return ok;
};
