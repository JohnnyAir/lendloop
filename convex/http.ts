/**
 * Signed endpoints for n8n. Every route is a POST whose whole input is in the signed body; see
 * `signedHttpAction` for the checks that run before any handler.
 */
import { httpRouter } from 'convex/server';
import { internal } from './_generated/api';
import { signedHttpAction, type HttpCtx } from './lib/functions.ts';
import type { N8N_RATE_LIMITS } from './lib/rateLimits.ts';
import { errorResponse, jsonResponse } from './lib/webhooks.ts';
import { toLocalDate } from './model/time.ts';
import {
  parseClaimBody,
  parseCompleteBody,
  parseOverdueLoansBody,
  parseWorkflowFailureBody,
} from './model/webhooks.ts';

type N8nRateLimit = (typeof N8N_RATE_LIMITS)[number];

const limitedBy = (name: N8nRateLimit) => (ctx: HttpCtx) =>
  ctx.runMutation(internal.n8n.spendRateLimit, { name });

const claim = signedHttpAction({
  allow: limitedBy('n8nClaim'),
  parse: parseClaimBody,
  handle: async (ctx, body) => {
    const result = await ctx.runMutation(internal.n8n.claim, { body });
    return result.status === 'ok'
      ? jsonResponse(200, { decision: result.decision, eventKey: result.eventKey })
      : errorResponse(404);
  },
});

const complete = signedHttpAction({
  allow: limitedBy('n8nComplete'),
  parse: parseCompleteBody,
  handle: async (ctx, { eventKey }) => {
    const result = await ctx.runMutation(internal.n8n.complete, { eventKey });
    switch (result.status) {
      case 'delivered':
        return jsonResponse(200, {
          eventKey: result.eventKey,
          status: 'delivered',
          deliveredAt: result.deliveredAt,
        });
      case 'not_found':
        return errorResponse(404);
      case 'not_claimed':
        return errorResponse(409);
    }
  },
});

const overdueLoans = signedHttpAction({
  allow: limitedBy('n8nOverdueLoans'),
  parse: parseOverdueLoansBody,
  handle: async (ctx, { cursor }) => {
    const page = await ctx.runQuery(internal.n8n.listOverdueLoans, {
      asOf: toLocalDate(Date.now()),
      cursor,
    });
    return jsonResponse(200, page);
  },
});

const workflowFailures = signedHttpAction({
  allow: limitedBy('n8nWorkflowFailures'),
  parse: parseWorkflowFailureBody,
  handle: async (ctx, report) => {
    const result = await ctx.runMutation(internal.n8n.recordWorkflowFailure, report);
    return result.status === 'conflict'
      ? errorResponse(409)
      : jsonResponse(200, { executionId: report.executionId, status: 'recorded' });
  },
});

const http = httpRouter();

http.route({ path: '/n8n/deliveries/claim', method: 'POST', handler: claim });
http.route({ path: '/n8n/deliveries/complete', method: 'POST', handler: complete });
http.route({ path: '/n8n/overdue-loans', method: 'POST', handler: overdueLoans });
http.route({ path: '/n8n/workflow-failures', method: 'POST', handler: workflowFailures });

export default http;
