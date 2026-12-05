# Convex and Clerk patterns

Rules for everything under `convex/`. Based on the
[Convex best practices](https://docs.convex.dev/understanding/best-practices/)
and the Clerk + Convex auth guidance, adapted to LendLoop.

## Function surface

- Every **public** `query`, `mutation` and `action` has an `args` validator
  (and a `returns` validator where the shape matters to callers). No public
  function takes `v.any()`.
- Every public function is **deny by default**: it resolves the caller through
  one shared helper (for example `requireUser(ctx)` / `requireAdmin(ctx)`, or a
  `customQuery`/`customMutation` wrapper from `convex-helpers`) before reading
  or writing anything private. The only unauthenticated public function is the
  public tool list: available tools only, projected to name and category — never
  the whole document, owner fields, or ids that lead to the owner.
- Functions called by the scheduler, crons, HTTP actions or `ctx.run*` are
  `internalQuery` / `internalMutation` / `internalAction` and are referenced via
  `internal.*`, never `api.*`.
- Public wrappers stay thin. Business rules live in plain TypeScript helpers
  (for example `convex/model/loans.ts`) that take explicit inputs and are unit
  tested without Convex.

## Identity, roles and ownership

- Identity comes only from `ctx.auth.getUserIdentity()` (Clerk JWT verified by
  Convex via `auth.config.ts`). Map it to a `users` row by the token's
  `subject` / `tokenIdentifier`, never by email or a client-supplied id.
- Role is read from a server-trusted source: the `users` row, or a Clerk
  session-token claim backed by `publicMetadata` (settable only by the Clerk
  backend). A role in `args` is ignored by design and is a blocker if trusted.
  Never read a role from Clerk `unsafeMetadata`: the user can write it.
- A role claim inside a JWT stays valid until the token refreshes. Admin checks
  on sensitive actions should read the `users` row, which revokes immediately.
- The first admin is set by an operator through an internal mutation or the
  Convex dashboard, never by a public function or a self-service flow.
- If Clerk webhooks sync users into Convex, verify their Svix signature in the
  HTTP action before acting on them.
- Ownership is checked against the stored record: load the tool or request by
  id, then compare its `ownerId` / `borrowerId` with the caller. Never accept an
  `ownerId` from the client for authorization.
- One authorization helper per rule (`requireToolOwner`, `requireLoanParty`,
  `requireAdmin`), reused everywhere. Duplicated inline checks drift.
- Expected denials throw `ConvexError` with a stable code (`FORBIDDEN`,
  `NOT_FOUND`) and no internal detail. Prefer `NOT_FOUND` over `FORBIDDEN` when
  revealing existence would leak information.

## Data access

- Query with `withIndex`, not `.filter`, and define the index in `schema.ts`.
  Use `.collect()` only on bounded sets; paginate or `.take(n)` otherwise.
- Pass the table name to `ctx.db.get/patch/replace/delete` as the first
  argument.
- Do not call `Date.now()` inside a **query** (breaks caching and reactivity).
  Pass a rounded time from the caller, or derive status in a scheduled
  mutation. Mutations and actions may read the clock.
- Mutations are transactions: do read-check-write (overlap checks, status
  transitions, idempotency lookups) inside a single mutation, not across
  several `ctx.runMutation` calls from an action.
- Await every promise, including `ctx.scheduler.runAfter` and `ctx.db.patch`.

## Domain state

- A borrow request is a discriminated status, for example
  `pending → approved | declined | cancelled`, `approved → returned`, with
  overdue derived from `endDate` and status rather than stored as a separate
  flag that can drift. The transition table lives in one pure function used by
  every mutation.
- Validate dates server-side: `startDate <= endDate`, not in the past at
  creation, and no overlap with another approved loan for the same tool.
- A user cannot borrow their own tool.

## Environment and secrets

- Secrets are Convex environment variables, read in one module and validated
  at use; a missing secret fails closed with a clear error.
- Nothing secret is ever prefixed `NEXT_PUBLIC_`. The client only knows the
  Convex URL and Clerk publishable key.
