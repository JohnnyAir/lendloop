import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import { rateLimitTables } from 'convex-helpers/server/rateLimit';
import { CANCEL_REASONS, DECLINE_REASONS, REMOVAL_REASONS } from './model/requests.ts';
import { CATEGORIES, CONDITIONS } from './model/validators.ts';
import { DELIVERY_ERROR_CODES } from './model/delivery.ts';
import { ROLES } from './model/users.ts';
import { WORKFLOW_ERROR_CODES } from './model/webhooks.ts';

/** A union validator of string literals, built from a constant list. */
export const literals = <T extends string>(values: readonly [T, T, ...T[]]) =>
  v.union(...values.map((value) => v.literal(value)));

export const roleValidator = literals(ROLES);
export const categoryValidator = literals(CATEGORIES);
export const conditionValidator = literals(CONDITIONS);

export const listingValidator = v.union(
  v.object({ status: v.literal('listed') }),
  v.object({
    status: v.literal('removed'),
    removedBy: v.id('users'),
    removedAt: v.number(),
    reason: literals(REMOVAL_REASONS),
  }),
);

export const requestStateValidator = v.union(
  v.object({ status: v.literal('pending') }),
  v.object({ status: v.literal('approved'), approvedAt: v.number() }),
  v.object({
    status: v.literal('declined'),
    declinedAt: v.number(),
    reason: literals(DECLINE_REASONS),
  }),
  v.object({
    status: v.literal('cancelled'),
    cancelledAt: v.number(),
    reason: literals(CANCEL_REASONS),
  }),
  v.object({ status: v.literal('returned'), approvedAt: v.number(), returnedAt: v.number() }),
);

/** A status a request enters, with its reason: what a notification is about. */
export const requestEventValidator = v.union(
  v.object({ status: v.literal('pending') }),
  v.object({ status: v.literal('approved') }),
  v.object({ status: v.literal('declined'), reason: literals(DECLINE_REASONS) }),
  v.object({ status: v.literal('cancelled'), reason: literals(CANCEL_REASONS) }),
  v.object({ status: v.literal('returned') }),
);

/** Where an outbox row is in delivery; mirrors `Delivery` in model/delivery.ts. */
export const deliveryValidator = v.union(
  v.object({ status: v.literal('queued'), attempts: v.number() }),
  v.object({ status: v.literal('claimed'), attempts: v.number(), leaseUntil: v.number() }),
  v.object({ status: v.literal('delivered'), attempts: v.number(), deliveredAt: v.number() }),
  v.object({
    status: v.literal('failed'),
    attempts: v.number(),
    failedAt: v.number(),
    errorCode: literals(DELIVERY_ERROR_CODES),
  }),
);

export default defineSchema({
  ...rateLimitTables,
  users: defineTable({
    tokenIdentifier: v.string(),
    firstName: v.string(),
    // Used only to send this user's notifications; never returned to other users.
    email: v.string(),
    role: roleValidator,
    // Present means an admin marked this user a Trusted Lender.
    trustedLender: v.optional(v.object({ markedBy: v.id('users'), markedAt: v.number() })),
  })
    .index('by_token', ['tokenIdentifier'])
    .index('by_email', ['email']),
  tools: defineTable({
    // Never returned to a client.
    ownerId: v.id('users'),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
    listing: listingValidator,
    updatedAt: v.number(),
  })
    .index('by_owner_listing', ['ownerId', 'listing.status'])
    // Newest first for the unfiltered views, so no category is starved by a bounded scan.
    .index('by_listing', ['listing.status'])
    .index('by_listing_category', ['listing.status', 'category']),
  borrowRequests: defineTable({
    toolId: v.id('tools'),
    // Copied from the tool when the request is created, never from arguments.
    ownerId: v.id('users'),
    borrowerId: v.id('users'),
    // Calendar dates as YYYY-MM-DD in the neighbourhood time zone.
    startDate: v.string(),
    endDate: v.string(),
    note: v.optional(v.string()),
    state: requestStateValidator,
  })
    // startDate lets availability read only the loans that have started.
    .index('by_tool_status', ['toolId', 'state.status', 'startDate'])
    .index('by_borrower', ['borrowerId'])
    // Finds a borrower's open request for a tool, so one borrower holds at most one.
    .index('by_borrower_tool_status', ['borrowerId', 'toolId', 'state.status'])
    .index('by_owner', ['ownerId'])
    .index('by_status_end', ['state.status', 'endDate'])
    // The expiry cron reads pending requests whose start date has passed.
    .index('by_status_start', ['state.status', 'startDate']),
  // The outbox and activity log: one row per notification or reminder, keyed for idempotency.
  automationEvents: defineTable({
    // The request a notification or reminder is about; absent for notices to a lender about an
    // admin action, which name their tool or user in `notice`.
    requestId: v.optional(v.id('borrowRequests')),
    idempotencyKey: v.string(),
    notice: v.union(
      v.object({ kind: v.literal('request_notification'), event: requestEventValidator }),
      v.object({ kind: v.literal('overdue_reminder'), date: v.string() }),
      v.object({ kind: v.literal('listing_removed'), toolId: v.id('tools') }),
      v.object({
        kind: v.literal('trusted_lender_changed'),
        userId: v.id('users'),
        trusted: v.boolean(),
      }),
    ),
    delivery: deliveryValidator,
  })
    .index('by_key', ['idempotencyKey'])
    .index('by_request', ['requestId'])
    .index('by_delivery_status', ['delivery.status']),
  // Failed n8n runs, written by the error workflow. Codes and names only: no payloads or messages.
  workflowFailures: defineTable({
    executionId: v.string(),
    workflowName: v.string(),
    failedNode: v.string(),
    errorCode: literals(WORKFLOW_ERROR_CODES),
    occurredAt: v.number(),
  }).index('by_execution', ['executionId']),
});
