import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export const roleValidator = v.union(v.literal('user'), v.literal('admin'));

export default defineSchema({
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
});
