# LendLoop implementation plan

This plan covers how LendLoop gets built: the architecture, the data model, the
integration contracts, the local stack, and an ordered list of pull-request-sized
tasks with acceptance criteria. Requirement IDs (`PUB-*`, `APP-*`, `RBAC-*`,
`AUT-*`, `DEL-*`) refer to
[requirements](../.agents/skills/lendloop-engineering/references/requirements.md).
The engineering rules are in [AGENTS.md](../AGENTS.md) and the
[`lendloop-engineering`](../.agents/skills/lendloop-engineering/SKILL.md) skill.
This plan doesn't repeat them. It records how they apply here.

A task below is done only when the
[`quality-agent`](../.agents/skills/quality-agent/SKILL.md) skill returns
`VERDICT: pass` on that task's exact tree. Each task is tracked as a GitHub issue
labelled `plan`, and each issue links back to its section in this plan.

## 1. Scope

In scope: every requirement in the brief, including the bonus (AUT-7), shipped
at production quality.

Out of scope until someone asks for it (YAGNI):

- payments and deposits
- messaging between users
- photo uploads
- search beyond the category filter
- multiple neighbourhoods (multi-tenancy)
- a real email provider. Local email goes to Mailpit. Production changes the
  n8n SMTP credential, not the code.

## 2. Stack

| Layer         | Choice                                                                 | Why                                                       |
| ------------- | ---------------------------------------------------------------------- | --------------------------------------------------------- |
| Web           | Next.js 16 (App Router, `proxy.ts`), React 19, TypeScript ~6.0         | Brief; current major                                      |
| UI            | Tailwind CSS v4, shadcn/ui components and blocks, `lucide-react` icons | Project decision; accessible Radix primitives, owned code |
| Forms         | `react-hook-form` + `zod` through the shadcn form pattern              | Form UX only; schemas built from the shared domain rules  |
| Auth          | Clerk (`@clerk/nextjs`) with the Convex JWT integration                | Brief                                                     |
| Data          | Convex (`convex`, `convex-helpers`, including its rate limiter)        | Brief; transactions, scheduler, crons, HTTP actions       |
| Automation    | n8n 2.x, self-hosted in Docker                                         | Brief                                                     |
| Local email   | Mailpit (Docker)                                                       | Real SMTP path; nothing leaves the machine                |
| Tests         | Vitest, `convex-test`, Testing Library, Playwright smoke with axe      | Testing guide                                             |
| Quality gates | The existing `npm run quality:agent`                                   | Definition of done                                        |

The lockfile pins exact versions as each dependency lands. Each task checks the
current release and its docs rather than relying on this table.

## 3. Architecture

```text
Browser ──Clerk session──▶ Next.js (App Router; proxy.ts protects /app/*)
   │                              │
   │ Convex React client          │ data access only through Convex
   │ (Clerk JWT, template "convex")
   ▼                              ▼
Convex ── public functions: userQuery/userMutation/adminQuery/adminMutation wrappers
   │   ── internal functions: scheduler, crons, HTTP actions
   │
   │ applyTransition → automationEvents row + scheduler ─▶ internal action ─▶ signed POST ─▶ n8n "request-notification"
   │                                                                                          │ claim ▸ send ▸ complete
   ◀── signed POST /n8n/deliveries/claim, /n8n/deliveries/complete ◀───────────────────────────┘
   ◀── signed POST /n8n/overdue-loans (paged) ◀── n8n "overdue-reminders" (daily) ── claim ▸ send ▸ complete
   ◀── signed POST /n8n/workflow-failures ◀────── n8n "error-handler" (error workflow)
```

Repository layout. When the scaffold lands, it replaces the target layout table
in the engineering skill.

```text
app/
  (public)/page.tsx          landing page and public tool list
  (app)/app/…                signed-in routes: tools, listings, requests, incoming, admin
  layout.tsx, globals.css
components/ui/               shadcn-generated primitives (owned code, linted like ours)
components/                  shared app shell pieces (site header, empty state)
features/
  tools/                     listing forms, tool cards, category filter
  requests/                  borrow dialog, request tables, status badges
  admin/                     admin tables and actions
  automation/                activity timeline ("Reminder sent 2 days ago")
lib/utils.ts                 shadcn `cn` helper only
convex/
  schema.ts, auth.config.ts, env.ts
  model/                     pure domain rules, validators, signing, time (no Convex server imports)
  lib/                       ctx-bound helpers: authz wrappers, applyTransition, enqueueEvent, removeListing
  users.ts tools.ts requests.ts admin.ts automation.ts
  http.ts                    signed endpoints for n8n
  crons.ts                   expire stale pending requests
n8n/workflows/               exported workflow JSON (no secrets, no pinData)
docker-compose.yml
docs/
```

`convex/model/` is the single home for domain rules. The app imports it for
`CATEGORIES`, text limits, `deriveAvailability`, `isOverdue` and date helpers.
Nothing is defined twice.

### Key decisions

1. **Identity.** Clerk issues a JWT from the `convex` JWT template, which
   includes only the user's verified primary email and first name. Convex
   verifies the token through `auth.config.ts`. After sign-in, the client calls
   `users.ensureCurrent`, which upserts a `users` row keyed by
   `tokenIdentifier`. Name and email come from the verified token, never from
   args. Until that row exists, the signed-in shell shows a loading state and
   passes `"skip"` to its queries, so the user never sees an error. No Clerk
   webhook is needed, because profile changes are picked up at the next
   sign-in.
2. **Roles.** `role: 'user' | 'admin'` lives on the `users` row and defaults to
   `user`. An operator promotes the first admin with
   `npx convex run admin:setRole`, an `internalMutation`. No public function can
   change a role. Admin checks read the row, so a demotion takes effect on the
   next call. "Trusted Lender" is a mark, not a role.
3. **Authorization.** `convex/lib/auth.ts` has one helper per rule:
   `requireUser`, `requireAdmin`, `requireToolOwner`, `requireRequestParty` and
   `requireRequestToolOwner`. They are exposed through the `convex-helpers`
   wrappers `userQuery`, `userMutation`, `adminQuery` and `adminMutation`.
   - Raw `query` and `mutation` are used only by the public tool list. An ESLint
     `no-restricted-imports` rule enforces this, with that one file
     allow-listed.
   - Denials throw `ConvexError({ code })`.
   - A resource the caller may not see returns `NOT_FOUND`, not `FORBIDDEN`.
4. **Time.** LendLoop serves one neighbourhood in one time zone. That zone is a
   constant, `NEIGHBOURHOOD_TIME_ZONE` in `convex/model/time.ts`; it is
   configuration, not a secret.
   - Loan dates are calendar dates stored as `YYYY-MM-DD` strings, which sort
     in date order.
   - `toLocalDate(timestampMs)` is pure. Mutations, actions and HTTP actions
     pass `Date.now()` to it at the edge. The client uses the same function to
     build the `asOf` argument for queries.
   - Queries never read the clock. `asOf` changes only what a view displays.
     No write or authorization path reads it.
5. **Availability.** A tool's availability is derived by
   `deriveAvailability({ listing, requests, asOf })` and never stored:
   - `removed`: the listing was removed.
   - `overdue`: an approved, unreturned loan has `endDate < asOf`.
   - `on_loan`: an approved, unreturned loan has `startDate <= asOf`.
   - `available`: otherwise.

   An unreturned loan blocks its tool until it is returned. One helper,
   `effectiveEndDate({ range, asOf })`, returns `max(endDate, asOf)`, and both
   `deriveAvailability` and the approval overlap check use it through
   `blockedRange({ range, asOf })`. `isOverdue`
   is the only definition of overdue. Approving a request whose start date has
   passed fails with `EXPIRED`. Approving a request also auto-declines the pending
   requests that overlap it, in the same transaction.

6. **Listing removal.** One helper,
   `removeListing(ctx, { tool, removedBy, reason })`, backs both `tools.remove`
   (the owner) and `admin.removeTool`. Removal is a soft delete, so loan
   history stays intact.
   - Pending requests are cancelled with `reason: 'listing_removed'`.
   - Approved loans that have not started are cancelled the same way.
   - An owner cannot remove a tool with a loan in progress (`LOAN_ACTIVE`). An
     admin can, and the loan stays visible until it is returned.
   - Restoring a listing is not a feature. `update` and `remove` on a removed
     tool return `NOT_FOUND`.
7. **State changes.** Every change to a request goes through
   `applyTransition(ctx, { request, to, reason, now })` in `convex/lib/`. It
   checks the pure `transition()` table, patches the row and enqueues one
   notification event. User actions, auto-decline, removal cascades and the
   expiry cron all use it, so no status change can skip the notification.
8. **Delivery and de-duplication.** `automationEvents` is both the outbox and the
   activity log. Each row's `delivery` field is a state machine:

   ```text
   queued → claimed(leaseUntil) → delivered
                     │      ▲
          lease expires     │ claim again
                     ▼      │
                  claimable ┘          queued | expired claim → failed (Convex gave up)
                                       failed → delivered (only by complete)
   ```

   - **Request notifications.** The transition enqueues a `queued` row and
     schedules `automation.deliver`. That action POSTs the signed minimal
     payload to n8n. n8n claims the event, sends the email and completes it,
     then returns `200`.
     - n8n replies through a "Respond to Webhook" node only after the send
       finishes, so an HTTP `200` means the email was sent.
     - Convex retries network errors, `5xx` and `429` with exponential backoff,
       up to 5 attempts in total.
     - Any other `4xx`, such as `401` on a signature mismatch, fails at once
       and records an error code.
     - The backoff is a small pure `nextRetryDelay(attempt)` on the scheduler.
       It is hand-rolled rather than built on `@convex-dev/action-retrier`,
       because it has to tell permanent errors from transient ones and write
       the outcome to the same row.
   - **Overdue reminders.** The claim endpoint creates the reminder row. Its key
     is derived on the server as `reminder:<requestId>:<today>`, so a second run
     on the same day finds `delivered` and gets `skip`.
   - **Claims.** A claim returns `proceed` when the row is queued, or claimed
     with an expired lease. It returns `skip` when the row is delivered, and
     `busy` when another run holds a live lease. On `busy`, the notification
     workflow answers `503`, so Convex retries later. The backoff schedule
     (1, 5, 15 and 30 minutes) outlasts the lease. De-duplication lives in
     Convex, inside one transaction, not in n8n static data.
   - **Lost completions.** If a send or a completion is lost, the lease
     expires (15 minutes). The activity view shows "Reminder not confirmed",
     and the next run retries. The error workflow records the failed run.
     Records are exactly-once, because there is one row per key. Emails are
     at-least-once: if a send succeeds but its completion is lost, a later
     claim can send it again. This rare duplicate is an accepted, documented
     residual risk. A completion means "some run sent it", not "this run sent
     it".
   - **Failure writes.** `automation.deliver` writes `failed` in one mutation
     that applies only when the row is `queued`, or `claimed` with an expired
     lease. Otherwise it leaves the row as it is. Claiming a `failed` row
     returns `skip`, so a replayed old payload cannot send an email that
     Convex has given up on. Completing a `failed` row moves it to
     `delivered`, because the send really happened.
   - **Request creation.** `requests.create` enqueues
     `notify:<requestId>:pending` (type `request.created`, sent to the owner)
     through `enqueueEvent(ctx, { requestId, event })` in `convex/lib/`.
     That helper inserts the row (once per key) and, from T11, schedules `automation.deliver`, and
     `applyTransition` uses it too. Keys come from one pure
     `notificationKey({ requestId, status, reason })`, which leaves out an
     absent reason.
   - **Unfinished final attempts.** If the last attempt's failure write finds a
     live lease, it schedules one follow-up at `leaseUntil`. The follow-up
     writes `failed` if the row is still `claimed`, so every notification
     reaches a terminal state.

9. **Signing.** `convex/model/signing.ts` implements the
   [contract](../.agents/skills/lendloop-engineering/references/n8n-integration.md)
   with Web Crypto only.
   - Verification uses `crypto.subtle.verify`, with a comment that says why.
   - A test vector in `convex/model/signing.vectors.json` is shared with the n8n
     Code nodes. The README documents it for checking them by hand.
   - The n8n verifier applies the full contract too: raw bytes, a strict
     integer timestamp within ±5 minutes, and `POST` plus the webhook path
     bound into the signature.
   - Every n8n → Convex call is a `POST`, so all of its input, including the
     paging cursor, is inside the signed body. The endpoints reject query
     strings.
10. **Rate limits.** These use the table-based rate limiter in
    `convex-helpers/server/rateLimit` (`convex/lib/rateLimits.ts`). The
    `@convex-dev/rate-limiter` component would need a deployment to generate
    its bindings, and the helper gives the same token buckets.
    - Tool creation: 20 per hour per user. Request creation: 10 per hour per
      user.
    - n8n endpoints count only calls whose signature verified, per endpoint:
      claim and complete 1,000 per minute, the others 60 per minute. Unsigned
      traffic is rejected before it reaches a bucket, so it cannot starve real
      calls.
    - Exceeding a limit returns `RATE_LIMITED` (HTTP `429`).
11. **Security headers.** These are set in `next.config.ts` and `proxy.ts`.
    - A nonce-based CSP, generated per request in `proxy.ts` and allowing only
      Clerk and the Convex URL. Clerk here includes the two hosts its
      components need: Cloudflare Turnstile (`challenges.cloudflare.com`, bot
      protection) and `img.clerk.com` (avatars). Static images, which the proxy
      skips, get a fallback policy with no script source.
    - `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, and
      `frame-ancestors 'none'`.
    - A Playwright smoke test catches a CSP that blocks Clerk or Convex.
12. **Data minimisation for signed-in views.**
    - `tools.list` returns the owner's first name, the Trusted Lender flag and
      `isMine`, never `ownerId` or an email.
    - Request views return only the other party's first name.
    - Only the payloads sent to n8n carry emails.

## 4. Data model (`convex/schema.ts`)

Validators and text limits live once, in `convex/model/validators.ts`, as
constants: `TOOL_NAME_MAX = 80`, `TOOL_DESCRIPTION_MAX = 500`,
`REQUEST_NOTE_MAX = 280`, and `LOAN_MAX_DAYS = 30` (inclusive, so
`end − start ≤ 29`). Convex `args` validators and the client form schemas are
both built from these constants and the pure parse functions. All text is
trimmed and must not be empty. Names, descriptions, notes and the first name
taken from the token reject control characters, including CR and LF, so user text cannot inject mail headers.

### `users`

| Field             | Type                                                   | Notes                                      |
| ----------------- | ------------------------------------------------------ | ------------------------------------------ |
| `tokenIdentifier` | string                                                 | From the Clerk JWT; unique                 |
| `firstName`       | string                                                 | Display name, from the token               |
| `email`           | string                                                 | Verified primary email; notifications only |
| `role`            | `'user' \| 'admin'`                                    | Set on the server only                     |
| `trustedLender`   | optional `{ markedBy: Id<'users'>, markedAt: number }` | Present means trusted; admin-set           |

Index: `by_token` (`tokenIdentifier`).

### `tools`

| Field         | Type                                                                                                              | Notes                        |
| ------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `ownerId`     | `Id<'users'>`                                                                                                     | Never returned to the client |
| `name`        | string                                                                                                            |                              |
| `category`    | `CATEGORIES` union: `power_tools`, `hand_tools`, `garden`, `kitchen`, `camping`, `cleaning`, `other`              |                              |
| `condition`   | `'new' \| 'good' \| 'fair' \| 'worn'`                                                                             |                              |
| `description` | string                                                                                                            |                              |
| `listing`     | `{ status: 'listed' } \| { status: 'removed'; removedBy; removedAt; reason: 'owner_removed' \| 'admin_removed' }` | A union, not flags           |
| `updatedAt`   | number                                                                                                            |                              |

Indexes: `by_owner_listing` (`ownerId`, `listing.status`), `by_listing_category` (`listing.status`,
`category`).

### `borrowRequests` (a request becomes a loan when approved)

| Field        | Type          | Notes                                                                      |
| ------------ | ------------- | -------------------------------------------------------------------------- |
| `toolId`     | `Id<'tools'>` |                                                                            |
| `ownerId`    | `Id<'users'>` | Denormalised for the incoming index; copied from the tool, never from args |
| `borrowerId` | `Id<'users'>` |                                                                            |
| `startDate`  | `YYYY-MM-DD`  | Not before today when the request is created                               |
| `endDate`    | `YYYY-MM-DD`  | `>= startDate`; at most `LOAN_MAX_DAYS` inclusive                          |
| `note`       | optional      | The borrower's message to the owner                                        |
| `state`      | union below   | Changed only through `applyTransition`                                     |

```ts
| { status: 'pending' }
| { status: 'approved'; approvedAt: number }
| { status: 'declined'; declinedAt: number; reason: 'owner' | 'overlap' }
| { status: 'cancelled'; cancelledAt: number; reason: 'borrower' | 'listing_removed' | 'expired' }
| { status: 'returned'; approvedAt: number; returnedAt: number }
```

These are the only transitions `transition()` allows:

| From       | To          | Reason            | Who                                            | Notified |
| ---------- | ----------- | ----------------- | ---------------------------------------------- | -------- |
| `pending`  | `approved`  | none              | tool owner; fails on overlap                   | borrower |
| `pending`  | `declined`  | `owner`           | tool owner                                     | borrower |
| `pending`  | `declined`  | `overlap`         | system, when another request is approved       | borrower |
| `pending`  | `cancelled` | `borrower`        | borrower                                       | owner    |
| `pending`  | `cancelled` | `listing_removed` | system, on listing removal                     | borrower |
| `pending`  | `cancelled` | `expired`         | system cron, once the start date has passed    | borrower |
| `approved` | `cancelled` | `listing_removed` | system, on removal, only before the start date | borrower |
| `approved` | `returned`  | none              | tool owner, who confirms the tool is back      | borrower |

Creating a request notifies the owner. Overdue is derived by
`isOverdue({ request, asOf })` (decision 5) and never stored. A loan due today is
not overdue. "Mark returned" is owner-only, because the lender is the
person who can confirm the tool is back.

Indexes:

- `by_tool_status` (`toolId`, `state.status`, `startDate`)
- `by_borrower` (`borrowerId`)
- `by_owner` (`ownerId`)
- `by_status_end` (`state.status`, `endDate`), for the overdue scan
- `by_status_start` (`state.status`, `startDate`), for the expiry cron
- `by_borrower_tool_status` (`borrowerId`, `toolId`, `state.status`): one open request per borrower per tool (`DUPLICATE_REQUEST`)

A request may start at most `BOOKING_HORIZON_DAYS` (90) ahead, and a tool may
have at most `PENDING_PER_TOOL_MAX` (50) pending requests (`REQUEST_LIMIT`).
Together they bound the rows an approval or a removal cascade touches.

### `automationEvents` (outbox and activity log)

| Field            | Type                                                                                                                                                                                                                      | Notes                                                                                                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requestId`      | `Id<'borrowRequests'>`, optional                                                                                                                                                                                          | Absent for lender notices about an admin action                                                                                                                                                     |
| `notice`         | `{ kind: 'request_notification'; event }` (the status entered, with its reason) \| `{ kind: 'overdue_reminder'; date }` \| `{ kind: 'listing_removed'; toolId }` \| `{ kind: 'trusted_lender_changed'; userId; trusted }` | The payload builder derives the type, reason and recipient from `event`                                                                                                                             |
| `idempotencyKey` | string                                                                                                                                                                                                                    | `notify:<requestId>:<status>[:<reason>]`, `reminder:<requestId>:<date>`, `notify:tool:<toolId>:removed` or `notify:user:<userId>:trusted:<time>` or `notify:user:<userId>:untrusted:<time>`; unique |
| `delivery`       | `{ status: 'queued'; attempts }`<br>`{ status: 'claimed'; attempts; leaseUntil }`<br>`{ status: 'delivered'; attempts; deliveredAt }`<br>`{ status: 'failed'; attempts; failedAt; errorCode }`                            | No error bodies and no PII                                                                                                                                                                          |

Ordering uses Convex's built-in `_creationTime`. Indexes: `by_key`
(`idempotencyKey`), `by_request` (`requestId`), `by_delivery_status`
(`delivery.status`).

### `workflowFailures`

The n8n error workflow writes these rows through the signed failure endpoint.

- Fields: `executionId` (the idempotency key), `workflowName`, `failedNode`,
  `errorCode`, `occurredAt`.
- Every string has a length limit, and `errorCode` is a union validator built
  from the same allow-list the error workflow uses.
- No payloads, and no messages that could carry PII.
- Index: `by_execution`.

## 5. Convex function surface

| Function                                    | Kind              | Access, and what it returns                                                                                                                                                         | Req           |
| ------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `tools.listPublic({ asOf })`                | query (no auth)   | Anyone. `{ tools: [{ name, category }], truncated }` for tools `available` on `asOf`. Scans at most 300 listed tools, returns at most 100; `asOf` must be a valid `YYYY-MM-DD` date | PUB-2         |
| `users.ensureCurrent`                       | mutation          | Signed in                                                                                                                                                                           | RBAC-2        |
| `users.getCurrent`                          | query             | Signed in. Own `firstName`, `role` and `isTrustedLender`                                                                                                                            | RBAC-2        |
| `tools.list({ category, asOf, cursor })`    | query (paginated) | Signed in. Availability, owner first name, `isTrustedLender`, `isMine`                                                                                                              | APP-5         |
| `tools.listMine`                            | query             | Signed in                                                                                                                                                                           | APP-6         |
| `tools.create`                              | mutation          | Signed in. Args: `name`, `category`, `condition`, `description` only                                                                                                                | APP-1         |
| `tools.update`                              | mutation          | Owner, listed tools only. Same args plus `toolId`                                                                                                                                   | APP-1, RBAC-1 |
| `tools.remove`                              | mutation          | Owner, listed tools only                                                                                                                                                            | RBAC-1        |
| `requests.create`                           | mutation          | Signed in. Not your own tool; listed tools only                                                                                                                                     | APP-2         |
| `requests.approve` / `decline`              | mutation          | Tool owner                                                                                                                                                                          | APP-3         |
| `requests.cancel`                           | mutation          | Borrower; pending only                                                                                                                                                              | RBAC-3        |
| `requests.markReturned`                     | mutation          | Tool owner; approved only                                                                                                                                                           | APP-4         |
| `requests.listMine` / `listIncoming`        | query (paginated) | Parties only, with an activity summary                                                                                                                                              | APP-6, AUT-7  |
| `admin.removeTool`                          | mutation          | Admin                                                                                                                                                                               | RBAC table    |
| `admin.listLoans({ status, asOf, cursor })` | query (paginated) | Admin. `requestId`, tool name, both first names, dates, phase on `asOf` (`upcoming`, `on_loan`, `overdue`, `returned`), last delivery status                                        | RBAC table    |
| `admin.listUsers({ cursor })`               | query (paginated) | Admin. `userId`, `firstName`, `role`, `isTrustedLender`; no email                                                                                                                   | RBAC table    |
| `admin.setTrustedLender`                    | mutation          | Admin                                                                                                                                                                               | RBAC table    |
| `admin.listAutomationFailures`              | query (paginated) | Admin                                                                                                                                                                               | AUT-6         |
| `admin.setRole`                             | internalMutation  | An operator, through the CLI only                                                                                                                                                   | RBAC-2        |
| `automation.deliver`                        | internalAction    | Scheduler                                                                                                                                                                           | AUT-1         |
| `POST /n8n/deliveries/claim`                | httpAction        | n8n, signed                                                                                                                                                                         | AUT-2, AUT-5  |
| `POST /n8n/deliveries/complete`             | httpAction        | n8n, signed, idempotent                                                                                                                                                             | AUT-2, AUT-5  |
| `POST /n8n/overdue-loans`                   | httpAction        | n8n, signed, paged                                                                                                                                                                  | AUT-2         |
| `POST /n8n/workflow-failures`               | httpAction        | n8n, signed, idempotent                                                                                                                                                             | AUT-6         |

Every `returns` shape is a validator, and a test asserts its exact key set.

`listPublic` takes `asOf` from an anonymous client, which cannot be clamped
without a clock in the query. Choosing another date reveals only whether a
named tool is free on that date, never who owns or borrows it. This is
accepted.

`listPublic` is anonymous, so its cost is bounded per call rather than per
caller: one index range over the newest 300 listed tools, plus one small index
read per tool for the earliest approved loan that has started by `asOf`
(approved loans never overlap, so it is also the one with the earliest end).
Varying `asOf` defeats Convex's query cache, so a caller can repeat that
bounded work; this is accepted and left to Convex's platform limits. Signed-in lists clamp their page size to 50.

## 6. Integration contracts

All HTTP endpoints verify the signature over the raw body before they parse
it. They reject timestamps more than ±5 minutes from now, reject query strings,
answer `401` with a generic body when verification fails, and log only the
reason code.

### Convex → n8n: request notification (AUT-1, AUT-3)

`POST $N8N_REQUEST_WEBHOOK_URL`, signed with `N8N_WEBHOOK_SECRET`.

```json
{
  "eventKey": "notify:<requestId>:cancelled:listing_removed",
  "type": "request.cancelled",
  "reason": "listing_removed",
  "recipient": { "email": "…", "firstName": "…" },
  "tool": { "name": "Cordless drill" },
  "dates": { "start": "2027-01-10", "end": "2027-01-12" }
}
```

The recipient comes from the transition table in section 4, and
`request.created` goes to the owner. The payload carries
no ids other than `eventKey`, no email of the other party, and no description
or note.

Lender notices about an admin action use the same webhook with a smaller
payload: `listing.removed` carries `eventKey`, `type`, `recipient` and `tool`;
`trusted_lender.marked` and `trusted_lender.unmarked` carry `eventKey`, `type`
and `recipient`. Neither carries dates or the admin's identity.

### n8n → Convex (AUT-2, AUT-5, AUT-6)

Signed with `CONVEX_WEBHOOK_SECRET`. The method and the path are part of the
signature.

- `POST /n8n/overdue-loans` with body `{ cursor: string | null }` returns
  `{ asOf, loans: [{ requestId, borrower: { email, firstName }, toolName, dueDate, daysOverdue }], nextCursor: string | null }`.
  - Pages hold 100 loans and are ordered by due date. The workflow loops until
    `nextCursor` is `null`.
  - It excludes loans whose reminder for `asOf` is already `delivered`.
- `POST /n8n/deliveries/claim`
  - Body: `{ kind: 'request_notification', eventKey }` or
    `{ kind: 'overdue_reminder', requestId }`.
  - Returns `{ decision: 'proceed' | 'skip' | 'busy', eventKey }`. For a reminder, the
    server derives the key as `reminder:<requestId>:<today>`.
  - `requestId` is validated with `normalizeId`.
  - A reminder for a loan that is no longer overdue returns `skip`.
  - An unknown `eventKey` returns `404`.
- `POST /n8n/deliveries/complete` with body `{ eventKey }` marks a `claimed`
  event, or a `failed` one that a run had claimed, `delivered`. Completing an
  event that is already delivered returns `200` with the same record.
  Completing an event no run has claimed (`queued`, or `failed` with no
  attempts) returns `409`.
- `POST /n8n/workflow-failures` with body
  `{ executionId, workflowName, failedNode, errorCode }`. It is idempotent on
  `executionId`.

- A reused `executionId` with a different body returns `409`.
- `N8N_REQUEST_WEBHOOK_URL` must be `https` outside local development;
  `convex/env.ts` enforces this.

Every non-`2xx` response stops the n8n workflow, so the error workflow runs.
`skip` and `busy` are `200` responses. A Switch node routes `skip` past the
send, and routes `busy` to a `503` reply (notifications) or past the send
(reminders, which the next run retries).

## 7. n8n workflows (DEL-2)

| Workflow               | Trigger                                                         | Steps                                                                                                                                                                              |
| ---------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `request-notification` | Webhook (Raw Body on; respond with a "Respond to Webhook" node) | Verify the HMAC (Code node, double-HMAC compare); `401` if it fails → claim → Switch on decision → render the template for `type`/`reason` → send email → complete → respond `200` |
| `overdue-reminders`    | Schedule, daily at 08:00 neighbourhood time                     | Loop over the pages of overdue loans → for each loan: claim → Switch on decision → send email → complete                                                                           |
| `error-handler`        | Error Trigger                                                   | Record the failure in Convex → email the operator (Mailpit) with workflow name, failed node, execution id and error code only                                                      |

- Emails are plain text. User-controlled values such as tool names are never
  rendered as HTML, so they cannot inject links or markup. The subject line
  uses only fixed text and the tool name, which the validators keep free of
  CR and LF.
- An unauthenticated request to the notification webhook gets a `401` from
  "Respond to Webhook" and the execution ends normally. It does not trigger
  the error workflow, so forged traffic cannot flood the operator's inbox or
  the failures table.
- The error workflow maps failures to a fixed allow-list of `errorCode`
  values by node type, such as `SMTP_FAILED` or `CONVEX_HTTP_FAILED`. It never
  forwards `error.message`, which can contain addresses or response bodies.
- Both business workflows set `settings.errorWorkflow` to `error-handler`.
- HTTP and email nodes retry on fail: 3 tries, 5 seconds apart.
- No node uses `continueOnFail`. `guard:n8n` passes on every export.
- n8n keeps no execution data for successful runs:
  `EXECUTIONS_DATA_SAVE_ON_SUCCESS=none`,
  `EXECUTIONS_DATA_SAVE_MANUAL_EXECUTIONS=false`, `EXECUTIONS_DATA_PRUNE=true`
  and `EXECUTIONS_DATA_MAX_AGE=168`. Failed runs, which can include a
  recipient's email, are kept for 7 days so they can be debugged. The README's
  data-minimisation section states this.

### How workflows get the HMAC secrets (spike at the start of T13)

Code nodes cannot read n8n credentials. A secret typed into a node parameter
would end up in the exported JSON. T13 starts with a time-boxed spike to find a
supported way to sign and verify in n8n without a literal secret in the
workflow. The candidates, in order of preference:

1. A credential-backed mechanism that the n8n version in use supports, such as
   external secrets, where the licence allows it. n8n Variables are not
   better than `$env`: any workflow editor can read them too. Whichever option
   is chosen, the spike records who can read the secret.
2. `$env` access for the two HMAC secrets only (`N8N_BLOCK_ENV_ACCESS_IN_NODE=false`).
   The n8n container's environment then holds nothing else secret:
   `N8N_ENCRYPTION_KEY` and the SMTP password are passed through `_FILE`
   variables and credentials, not plain environment variables. The README
   records the residual risk: anyone who can edit workflows can read those two
   secrets.

**Spike result (T13).** Option 2. The self-hosted n8n (2.x, community
edition) has no external secrets without an Enterprise licence, Code nodes
cannot read credentials, and Variables are readable by every editor. So the
two HMAC secrets are passed as environment variables and read with `$env`,
with `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`. Nothing else secret is in n8n's
environment. Who can read them: anyone with workflow edit access in n8n, and
anyone who can read the container's environment. The README records this.

## 8. Local stack: Docker (DEL-3)

`docker-compose.yml` runs everything except Next.js and Clerk, which is hosted.

| Service            | Image (pinned by digest)          | Purpose                                                                           |
| ------------------ | --------------------------------- | --------------------------------------------------------------------------------- |
| `convex-backend`   | `ghcr.io/convex/convex-backend`   | Self-hosted Convex, so Convex and n8n can reach each other on the compose network |
| `convex-dashboard` | `ghcr.io/convex/convex-dashboard` | Inspect data and run `admin:setRole`                                              |
| `n8n`              | `n8nio/n8n`                       | Workflows; a named volume for `/home/node/.n8n`                                   |
| `mailpit`          | `axllent/mailpit`                 | Catches all email; web UI on `:8025`                                              |

- Every port binds to `127.0.0.1`. Data lives in named volumes. No secret is
  bind-mounted from the repository.
- n8n runs with `NODE_FUNCTION_ALLOW_BUILTIN=crypto`, `GENERIC_TIMEZONE` set to
  the neighbourhood time zone, telemetry off, and the execution-data settings
  from section 7.
- `npm run dev` runs `next dev` and `convex dev` against the self-hosted
  backend.
- The README also documents an alternative: a Convex Cloud dev deployment plus
  an n8n reachable over HTTPS (n8n Cloud or a tunnel).

The production target is documented but not automated: Vercel for Next.js, a
Convex Cloud production deployment, and n8n Cloud or a hardened self-hosted n8n
behind TLS.

## 9. Environment variables

| Name                                | Where                   | Secret                      | Purpose                                                               |
| ----------------------------------- | ----------------------- | --------------------------- | --------------------------------------------------------------------- |
| `NEXT_PUBLIC_CONVEX_URL`            | Next.js                 | no                          | Convex client URL                                                     |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Next.js                 | no                          | Clerk frontend                                                        |
| `CLERK_SECRET_KEY`                  | Next.js                 | yes                         | Clerk server SDK (`proxy.ts`)                                         |
| `CLERK_JWT_ISSUER_DOMAIN`           | Convex env              | no                          | `auth.config.ts`                                                      |
| `N8N_REQUEST_WEBHOOK_URL`           | Convex env              | no                          | Notification webhook                                                  |
| `N8N_WEBHOOK_SECRET`                | Convex env, n8n (T13)   | yes                         | Convex → n8n HMAC                                                     |
| `CONVEX_WEBHOOK_SECRET`             | Convex env, n8n (T13)   | yes                         | n8n → Convex HMAC                                                     |
| `CONVEX_SELF_HOSTED_URL`            | CLI, local only         | no                          | Self-hosted Convex URL                                                |
| `CONVEX_SELF_HOSTED_ADMIN_KEY`      | CLI, local only         | yes                         | Self-hosted Convex admin key                                          |
| `INSTANCE_SECRET`                   | compose `.env`          | yes                         | Self-hosted Convex instance secret (the admin key is derived from it) |
| `N8N_ENCRYPTION_KEY_FILE`           | compose `.env` (a path) | yes (the file it points to) | n8n credential encryption key                                         |

`.env.example` lists the names with empty values. Convex reads its environment
variables in one module, `convex/env.ts`. A missing variable fails closed with
an error that names the variable but never includes a value.

## 10. Testing strategy

- **Pure modules** (`convex/model/*`): exhaustive Vitest tables, including
  every boundary. Times are given as explicit timestamps.
- **Convex functions** (`convex-test`), for every public function:
  - the rightful caller succeeds
  - a signed-out caller, another user and a non-admin are all denied
  - the transaction rules hold: overlap, auto-decline, removal cascade, expiry
    and the event enqueued for each transition
- **HTTP actions**: the full matrix of accepted and rejected signatures, the
  replay window, the claim and complete state machine, paging, and rate limits.
- **UI**: Testing Library tests for each display component's loading, empty,
  error and populated states. Playwright smoke tests for the public page, the
  CSP and the sign-in redirect, with axe checks.
- **n8n**: `guard:n8n` on every export, plus the end-to-end acceptance criteria
  in T13, run against the local stack.

## 11. How the tasks are worked

- One task per branch and PR, in order. A task can start before the previous
  one merges if it doesn't depend on it.
- Implementation runs in cloud sessions. A check that needs real Clerk or
  Convex credentials is listed in the PR as a manual step. It is never faked.
- Each PR merges once `quality-agent` returns `VERDICT: pass` and CI is green.
- Each task updates the README sections it affects, so DEL-3 grows with the
  code.

## 12. Tasks

GitHub issues: [T1](https://github.com/JohnnyAir/lendloop/issues/4), [T2](https://github.com/JohnnyAir/lendloop/issues/5), [T3](https://github.com/JohnnyAir/lendloop/issues/6), [T4](https://github.com/JohnnyAir/lendloop/issues/7), [T5](https://github.com/JohnnyAir/lendloop/issues/8), [T6](https://github.com/JohnnyAir/lendloop/issues/9), [T7](https://github.com/JohnnyAir/lendloop/issues/10), [T8](https://github.com/JohnnyAir/lendloop/issues/11), [T9](https://github.com/JohnnyAir/lendloop/issues/12), [T10](https://github.com/JohnnyAir/lendloop/issues/13), [T11](https://github.com/JohnnyAir/lendloop/issues/14), [T12](https://github.com/JohnnyAir/lendloop/issues/15), [T13](https://github.com/JohnnyAir/lendloop/issues/16), [T14](https://github.com/JohnnyAir/lendloop/issues/17), [T15](https://github.com/JohnnyAir/lendloop/issues/18).

Tasks are in dependency order. Sizes: S is about half a day, M about a day, L
about two days.

### T1: Scaffold the Next.js app, Tailwind and shadcn (M)

Covers APP-7 and DEL-1. Depends on nothing.

- Next.js 16 App Router, React 19, TypeScript, Tailwind v4, shadcn/ui init
  (neutral base colour, CSS variables), and `lucide-react`.
- Extend the tooling: `tsconfig` for `.tsx` and DOM (split app and scripts
  configs if needed), the ESLint configs for Next.js, React hooks and
  jsx-a11y, and the Prettier Tailwind plugin.
- Generated shadcn code is owned code. Adapt it until it passes the existing
  rules.
- Security headers, with the nonce CSP in `proxy.ts`, and
  `poweredByHeader: false`.
- Root layout, site header and footer, light and dark theme, and `not-found`
  and `error` boundaries.

Acceptance criteria:

- [ ] `npm run quality:agent` runs the `build` gate, and every gate is green.
- [ ] No existing lint rule is relaxed or excluded for any path, including
      `components/ui/**`.
- [ ] Responses carry a nonce CSP, `X-Content-Type-Options: nosniff`,
      `Referrer-Policy` and `frame-ancestors 'none'`. A unit test covers the
      header builder.
- [ ] The architecture table in the engineering skill matches the real layout,
      including `convex/lib/` for ctx-bound helpers.

### T2: Local stack with Docker Compose, Convex and env (M)

Covers DEL-3. Depends on T1.

- `docker-compose.yml` as described in section 8: images pinned by digest,
  ports on `127.0.0.1`, named volumes, healthchecks, and the n8n execution-data
  settings.
- Initialise `convex/` and commit `_generated`. Add `convex/env.ts`,
  `.env.example`, and the `dev` and `dev:stack` scripts.
- README: local setup, from clone to a running stack.

Acceptance criteria:

- [ ] `docker compose config` validates. `docker compose up` brings all four
      services up healthy. This is checked where Docker is available; otherwise
      the PR lists it as a manual step.
- [ ] `convex/env.ts` throws an error that names the missing variable and
      contains no value. A unit test covers it.
- [ ] `guard:secrets` passes, and every `.env*` file except `.env.example` is
      git-ignored.

### T3: Clerk auth, users and the authorization core (L)

Covers RBAC-1, RBAC-2 and PUB-3. Depends on T2.

- `@clerk/nextjs` with `ClerkProvider`, `proxy.ts` protecting `/app(.*)`,
  `ConvexProviderWithClerk`, and `convex/auth.config.ts`.
- The `users` table, `users.ensureCurrent`, `users.getCurrent`, and the
  internal `admin.setRole`.
- The helpers and wrappers in `convex/lib/auth.ts`, and the lint rule that
  restricts raw `query` and `mutation` imports.
- Sign-in and sign-up pages, the signed-in shell with a user menu, and the
  loading state shown until `ensureCurrent` has run.

Acceptance criteria:

- [ ] Every wrapper-based function throws `UNAUTHENTICATED` for a signed-out
      caller (`convex-test`).
- [ ] No args validator accepts a role, and `setRole` is not reachable through
      `api.*`. Tests cover both.
- [ ] Demoting an admin takes effect on the next call (test).
- [ ] `ensureCurrent` is idempotent and takes the name and email only from the
      token.
- [ ] `/app/*` redirects signed-out visitors to sign-in.

### T4: Domain model with pure rules (M)

Covers the rules behind APP-2 to APP-5 and AUT-1. Depends on T1, and can run in
parallel with T2 and T3.

`convex/model/` holds:

- `CATEGORIES`, `CONDITIONS`, the text-limit constants and the parsers
- `toLocalDate`, `parseIsoDate`, `doRangesOverlap` and `countLoanDays`
- `transition()`, `deriveAvailability()`, `effectiveEndDate()` and
  `isOverdue()`
- `claimDelivery()`, `completeDelivery()` and `failDelivery()` in
  `convex/model/delivery.ts`
- `notificationKey()`
- `selectRecipient()`, which picks the recipient from the status and reason
- `nextRetryDelay()`

Acceptance criteria:

- [ ] A table-driven test over every (from, to, reason) combination: each row
      in the transition table is allowed, and every other combination is
      rejected.
- [ ] `isOverdue` boundaries: a loan due today is not overdue; a loan due
      yesterday is.
- [ ] `deriveAvailability` table, including an approved loan with
      `endDate < asOf` (which gives `overdue`, not `available`) and the
      `start == asOf` and `end == asOf` cases.
- [ ] Overlap cases: touching ranges, containment and single-day loans.
      `deriveAvailability`, `isOverdue` and the overlap check share the same
      boundary fixtures.
- [ ] Text parsers reject CR, LF and other control characters.
- [ ] Delivery state machine table: claim gives `proceed` for queued and
      expired leases, `busy` for live leases, and `skip` for delivered and
      failed. A failure write leaves `delivered` unchanged.
- [ ] Date validation rejects an end before the start, a start in the past, an
      invalid date such as `2027-02-30`, and ranges of 31 days. It accepts
      ranges of 29 and 30 days.
- [ ] `toLocalDate` is correct on both sides of local midnight and of UTC
      midnight.
- [ ] `selectRecipient` is covered for every (status, reason) pair, including
      `pending` (creation, to the owner).
- [ ] `notificationKey` builds one key per (status, reason) pair, with no
      `undefined` segment.
- [ ] No module in `convex/model/` imports Convex server code, calls
      `Date.now()`, or calls `new Date()` without an argument. A
      `no-restricted-syntax` rule scoped to `convex/model/**` enforces this.

### T5: Tools backend (M)

Covers PUB-2, APP-1, APP-5, APP-6 and RBAC-1. Depends on T3 and T4.

- The `tools` table and its indexes.
- `tools.listPublic`, `tools.list`, `tools.listMine`, `tools.create`,
  `tools.update` and `tools.remove`, with `removeListing` as the shared helper.
  T7 adds the request cascade.
- The rate limiter, wired to tool creation.

Acceptance criteria:

- [ ] `listPublic` returns only tools that are available on `asOf`, with the
      scan and the output both bounded, as exactly `{ name, category }`. A
      malformed `asOf` is rejected. With 301 tools where the first 300 are
      unavailable, the result is marked `truncated`, and the page says it is
      showing some tools rather than "none available". A key-set test fails if a field is
      added.
- [ ] `tools.list` never returns `ownerId` or an email (key-set test).
- [ ] `update` and `remove` by another user return `NOT_FOUND`, and the owner
      succeeds. On a removed tool, the owner also gets `NOT_FOUND` and the
      stored listing does not change.
- [ ] The `update` validator rejects extra args such as `listing` or `ownerId`.
- [ ] The category filter uses an index, never `.filter`.
- [ ] Creating past the rate limit throws `RATE_LIMITED`.

### T6: Public landing page (S)

Covers PUB-1, PUB-2 and PUB-3. Depends on T3 and T5.

- A shadcn hero block with "LendLoop" and the tagline.
- A grid of public tools, each with its name and a category badge.
- A "Sign in to lend or borrow" button that opens Clerk sign-in. Signed-in
  visitors see "Go to dashboard" instead.
- Loading, empty and error states.

Acceptance criteria:

- [ ] The page renders available tools from Convex, and the response carries no
      owner data. The Playwright smoke test inspects the response.
- [ ] The button starts the Clerk flow, and axe reports no violations.

### T7: Borrow requests backend (L)

Covers APP-2, APP-3, APP-4, APP-6 and RBAC-3. Depends on T5.

- The `borrowRequests` table, the `automationEvents` table (the outbox rows
  only; delivery comes in T11), and `applyTransition`.
- `requests.create`, `approve`, `decline`, `cancel`, `markReturned`,
  `listMine` and `listIncoming`.
- Auto-decline on approve, the cascade in `removeListing`, and the daily cron
  that expires pending requests.

Acceptance criteria:

- [ ] Requests are rejected for your own tool, for a removed tool, and for
      dates that overlap an approved, unreturned loan, including an overdue
      one.
- [ ] Only the owner can approve, decline and mark returned. Only the borrower
      can cancel. A third user gets `NOT_FOUND` for each. Covered by a
      `convex-test` matrix.
- [ ] An illegal transition through the API is rejected, for example approving
      a declined request or marking a pending one returned.
- [ ] Of two overlapping approvals, the second fails. Approving a request
      whose start date was yesterday fails with `EXPIRED`; one that starts
      today is approved.
- [ ] Creating a request enqueues exactly one event, addressed to the owner.
      Scheduling its delivery comes with `automation.deliver` in T11.
- [ ] Approving a request declines the overlapping pending requests
      (`overlap`) and leaves non-overlapping ones pending.
- [ ] Owner removal and admin removal produce the same cascade: pending
      requests and not-yet-started approved loans are cancelled with
      `listing_removed`. An owner gets `LOAN_ACTIVE` when a loan is in
      progress.
- [ ] The expiry cron cancels pending requests whose start date has passed, and
      only those.
- [ ] Every transition above, including the system ones, enqueues exactly one
      `automationEvents` row with the expected key.
- [ ] Views return only requests where the caller is a party, as exact key
      sets.

### T8: Signed-in UI for tools and listings (M)

Covers APP-1, APP-5, APP-6 and APP-7. Depends on T5.

- `/app/tools`: a card grid with availability badges (available, on loan,
  overdue), a category filter (shadcn `ToggleGroup` or `Select`), and the
  Trusted Lender badge.
- `/app/listings`: a "My listings" table, a create and edit sheet built with the
  shadcn form, and delete behind a confirming `AlertDialog`.
- Sidebar navigation from the shadcn sidebar block.

Acceptance criteria:

- [ ] Form schemas are built from the limit constants and parsers in
      `convex/model`. A test rejects exactly `TOOL_NAME_MAX + 1` characters,
      and no numeric limit literal appears under `features/`.
- [ ] Server errors map to friendly messages that show no internal codes.
- [ ] Edit and delete controls appear only on your own listings, driven by
      `isMine`. The server still enforces this, as tested in T5.
- [ ] Each display component is tested in its loading, empty, error and
      populated states.

### T9: Signed-in UI for requests (M)

Covers APP-2, APP-3, APP-4 and APP-6. Depends on T7 and T8.

- A borrow dialog with the shadcn date-range `Calendar`, with booked ranges
  disabled.
- "My requests" and "Incoming requests" tables with status badges.
- Approve, decline, cancel and mark-returned actions, and overdue
  highlighting.

Acceptance criteria:

- [ ] Each action shows pending, success and error feedback, and a double
      submit is prevented.
- [ ] Overdue loans are marked with `isOverdue`, using an `asOf` built by
      `toLocalDate`.
- [ ] Behaviour tests cover the dialog's validation and each table's actions.

### T10: Admin (M)

Covers the admin rows of the RBAC table. Depends on T7 and T8.

- `admin.removeTool`, `admin.listLoans`, `admin.listUsers` and
  `admin.setTrustedLender`.
- `/app/admin` with tabs for loans, listings and users. The admin nav item
  appears only for admins.

Acceptance criteria:

- [ ] Every admin function denies a `user` and a signed-out caller (test).
- [ ] The admin return shapes match section 5 exactly (key-set tests), and no
      email is returned.
- [ ] Removing a listing records `admin_removed` and runs the shared cascade.
- [ ] The Trusted Lender mark shows on that lender's tools for every signed-in
      user.

### T11: Signing and notification delivery (L)

Covers AUT-1, AUT-3, AUT-4, AUT-5 and AUT-6. Depends on T7.

- `convex/model/signing.ts` and its shared test vectors.
- The delivery state machine (`claimDelivery`, `completeDelivery`, pure), the
  `automation.deliver` action, and the payload builder from section 6.

Acceptance criteria:

- [ ] Signing tests: a valid signature passes. A wrong secret, a tampered body,
      a stale timestamp, a non-integer timestamp, a missing header, and a
      signature made for another method or path all fail.
- [ ] Verification uses `crypto.subtle.verify`, and nothing compares
      signatures with `===`.
- [ ] A payload builder test asserts the exact key set for each event type,
      including `request.created`.
- [ ] A final transient failure recorded after n8n completed the event leaves
      the row `delivered`. One recorded during a live lease leaves it
      `claimed`, and the follow-up marks it `failed` once the lease expires
      uncompleted.
- [ ] A transient error (`503`) is retried up to 5 attempts and then recorded
      as `failed`. A `401` is recorded as `failed` after one attempt. A `200`
      leaves the event for n8n to complete.
- [ ] Enqueuing the same key twice creates no second row.
- [ ] A missing `N8N_WEBHOOK_SECRET` fails closed and records `failed` with
      `config_missing`, never `delivered`.

### T12: Convex HTTP endpoints for n8n (M)

Covers AUT-2, AUT-3, AUT-5 and AUT-6. Depends on T11.

- `convex/http.ts` with the four endpoints from section 6, the
  `workflowFailures` table, and the per-endpoint rate limits.

Acceptance criteria:

- [ ] Every endpoint returns `401` for every bad-signature case, without
      parsing the body, and rejects query strings.
- [ ] Unsigned requests do not use up the rate-limit bucket for signed calls.
- [ ] Claim and complete: a second claim on the same day returns `skip` once
      the reminder is delivered. A claim with an expired lease returns
      `proceed`. A claim with a live lease returns `busy`. Completing twice
      leaves one record. Completing a `queued` event returns `409`, and
      completing a `failed` one that n8n had claimed marks it `delivered`.
- [ ] A loan due today is not in the overdue list, and a loan that is no longer
      overdue gets `skip`.
- [ ] Claiming a `failed` event returns `skip`. A reused `executionId` with a
      different body returns `409`, and an unknown `errorCode` returns `400`.
- [ ] Paging: 101 overdue loans come back as two pages, and none are missing.
- [ ] The overdue response contains exactly the documented fields.

### T13: n8n workflows (L)

Covers AUT-1, AUT-2, AUT-3, AUT-4, AUT-6 and DEL-2. Depends on T2, T11 and T12.

- Start with the secret-source spike in section 7, and record the outcome.
- Build the three workflows in the compose n8n and export them to
  `n8n/workflows/`.
- README steps for importing the workflows, setting up credentials, and
  re-linking `settings.errorWorkflow`.

Acceptance criteria:

- [ ] `guard:n8n` passes. The exports contain no secret values, no `pinData`
      and no inline credentials.
- [ ] Both signing directions pass the shared test vector.
- [ ] End to end on the local stack:
  - [ ] A request status change produces exactly one email in Mailpit, and the
        event ends `delivered`.
  - [ ] A forged signature gets a `401`, and the Convex event ends `failed`.
  - [ ] A validly signed request with a timestamp 6 minutes old gets a `401`.
  - [ ] 50 forged POSTs produce no `workflowFailures` rows and no operator
        emails.
  - [ ] A tool named `<b>x</b><a href=//e>y</a>` arrives in Mailpit as literal
        text, with no `<a>` element.
  - [ ] Running the reminder workflow twice on the same day sends one email per
        overdue loan.
  - [ ] A forced SMTP failure leaves the event not delivered, records a
        `workflowFailures` row, and sends an operator email containing only the
        allowed fields.

### T14: Automation activity on loans (S, bonus)

Covers AUT-7. Depends on T9 and T12.

- An activity timeline on each request and loan, for example "Owner notified 3
  hours ago", "Reminder sent 2 days ago", "Reminder not confirmed" or
  "Notification failed".
- An admin tab for failures.

Acceptance criteria:

- [ ] The parties to a loan see only that loan's activity. Admins see all
      activity.
- [ ] Relative times come from the stored timestamp, with the absolute time in
      a tooltip.
- [ ] A failed or unconfirmed delivery is shown, never hidden.

### T15: README, hardening and release check (M)

Covers DEL-3 and a final security pass. Depends on all the other tasks.

- README: an architecture diagram, setup, environment variables, the security
  and data-minimisation decisions, admin bootstrap, and production deployment
  notes.
- The Playwright smoke suite runs in CI.
- A `quality-agent` run over the whole repository, and a `security-review` of
  the whole app.

Acceptance criteria:

- [ ] A new developer can go from clone to a working local stack using only the
      README. Tested as a dry run in a clean cloud session.
- [ ] A table in the README maps every requirement ID to the code and tests
      that satisfy it.
- [ ] The full-repository quality-agent run returns `VERDICT: pass`.

## 13. Open questions

None of these block T1 to T4. Each must be decided before the task that needs
it.

1. **Clerk application (T3).** Use an existing Clerk application or create a
   new one. To run anything beyond unit tests, cloud sessions need a
   development instance's keys as environment secrets.
2. **Notification channel (T13).** The plan sends email over SMTP (Mailpit
   locally). Slack or Discord can be added later as another n8n branch.
3. **n8n secret source (T13).** The spike in section 7 decides this. If it falls
   back to `$env`, that choice and its residual risk go into the README.
