# LendLoop implementation plan

How LendLoop gets built: the architecture, the data model, the integration
contracts, the local stack, and an ordered list of pull-request-sized tasks with
acceptance criteria. Requirement IDs (`PUB-*`, `APP-*`, `RBAC-*`, `AUT-*`,
`DEL-*`) refer to
[requirements](../.agents/skills/lendloop-engineering/references/requirements.md).
Engineering rules live in [AGENTS.md](../AGENTS.md) and the
[`lendloop-engineering`](../.agents/skills/lendloop-engineering/SKILL.md) skill;
this plan does not repeat them, it decides how to apply them.

Every task below is done only when the
[`quality-agent`](../.agents/skills/quality-agent/SKILL.md) skill returns
`VERDICT: pass` on the task's exact tree. Each task is tracked as a GitHub issue
labelled `plan`; the issue links back to its section here.

## 1. Scope

In scope: every requirement in the brief, including the bonus (AUT-7), shipped
at production quality. Out of scope (YAGNI until asked): payments, deposits,
messaging between users, photo uploads, search beyond category filter,
multi-neighbourhood tenancy, and real email delivery providers (local email goes
to Mailpit; production swaps the n8n SMTP credential, not code).

## 2. Stack and versions

| Layer         | Choice                                                                                 | Why                                                               |
| ------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Web           | Next.js 16 (App Router, `proxy.ts`), React 19, TypeScript ~6.0                         | Brief; current major                                              |
| UI            | Tailwind CSS v4 + shadcn/ui components and blocks, `lucide-react` icons                | John's choice; accessible Radix primitives, code we own           |
| Forms         | `react-hook-form` + `zod` via the shadcn `Form`/`Field` pattern                        | Client-side UX validation only; Convex validators are the control |
| Auth          | Clerk (`@clerk/nextjs`) with the Convex JWT integration                                | Brief                                                             |
| Data          | Convex (`convex`, `convex-helpers`, `@convex-dev/rate-limiter`)                        | Brief; transactions, scheduler, crons, HTTP actions               |
| Automation    | n8n 2.x, self-hosted in Docker                                                         | Brief                                                             |
| Local email   | Mailpit (Docker)                                                                       | Real SMTP path, nothing leaves the machine                        |
| Tests         | Vitest, `convex-test` (edge-runtime env), Testing Library, Playwright smoke            | Testing guide                                                     |
| Quality gates | Existing `npm run quality:agent` (typecheck, lint, format, test, guards, audit, build) | Definition of done                                                |

Exact versions are pinned by the lockfile when each dependency lands. The
scaffold task checks the current releases and their docs rather than trusting
this table.

## 3. Architecture

```text
Browser ──Clerk session──▶ Next.js (App Router, proxy.ts protects /app/*)
   │                              │
   │ Convex React client          │ no server-side data access except via Convex
   │ (Clerk JWT, template "convex")
   ▼                              ▼
Convex ── public queries/mutations: requireUser / requireAdmin, args validators
   │   ── internal functions: scheduler, crons, HTTP actions
   │
   │ outbox row + scheduler.runAfter(0) ─▶ internal action ─▶ signed POST ─▶ n8n "Request notification"
   │                                                                              └─▶ SMTP (Mailpit)
   ◀── signed GET /n8n/overdue-loans ────────── n8n "Overdue reminders" (daily cron)
   ◀── signed POST /n8n/reminders (idempotent) ─┘        └─▶ SMTP (Mailpit)
   ◀── signed POST /n8n/workflow-failures ───── n8n "Error handler" (error workflow)
```

Repository layout (adjusts the target table in the engineering skill once the
scaffold lands):

```text
app/
  (public)/page.tsx          landing page + public tool list
  (app)/app/…                signed-in routes: tools, listings, requests, incoming, admin
  layout.tsx, globals.css
components/ui/               shadcn-generated primitives (owned code, reviewed like ours)
components/                  shared app components (site header, empty state, …)
features/
  tools/                     listing forms, tool cards, category filter
  requests/                  borrow dialog, request tables, status badges
  admin/                     admin tables and actions
  automation/                activity timeline ("Reminder sent 2 days ago")
lib/                         client-only helpers (date formatting, cn)
shared/                      pure code used by both app and convex (signing, domain unions)
convex/
  schema.ts
  auth.config.ts
  model/                     pure domain + authz helpers (unit-tested without Convex)
  users.ts tools.ts requests.ts admin.ts automation.ts
  http.ts                    signed endpoints for n8n
  crons.ts                   housekeeping (expire stale pending requests)
n8n/workflows/               exported workflow JSON (no secrets, no pinData)
docker/                      compose support files
docker-compose.yml
docs/
```

### Key decisions

1. **Identity.** Clerk issues a JWT from the `convex` JWT template; Convex
   verifies it via `auth.config.ts`. A `users` row is upserted from the token on
   sign-in (`users.ensureCurrent` mutation, keyed by `tokenIdentifier`). Name and
   email come from verified token claims, never from args. No Clerk webhook is
   needed; profile changes are picked up on the next sign-in. Admin checks read
   the `users` row, so demotion takes effect immediately.
2. **Roles.** `role: 'user' | 'admin'` lives on the `users` row and defaults to
   `user`. The first admin is promoted by an operator with
   `npx convex run admin:setRole` (an `internalMutation`). No public function can
   change a role. "Trusted Lender" is a separate mark, not a role.
3. **Authorization.** One helper per rule in `convex/model/authz.ts`
   (`requireUser`, `requireAdmin`, `requireToolOwner`, `requireRequestParty`,
   `requireToolOwnerOfRequest`), exposed through `convex-helpers`
   `customQuery`/`customMutation` wrappers (`userQuery`, `userMutation`,
   `adminQuery`, `adminMutation`). Raw `query`/`mutation` is only used for the
   public tool list, and ESLint `no-restricted-imports` in `convex/*.ts` enforces
   that (allow-listed file). Denials throw `ConvexError({ code })`; a resource the
   caller may not see is `NOT_FOUND`, not `FORBIDDEN`.
4. **Dates.** Loan dates are calendar dates stored as ISO `YYYY-MM-DD` strings
   (lexicographic order equals date order). "Today" for overdue and expiry is
   computed in UTC in mutations, actions and HTTP actions only. Queries never
   call `Date.now()`; views that need "today" take an `asOf` date arg that only
   changes display grouping, never authorization or writes.
5. **Availability.** A tool's availability is derived, never stored as a flag:
   `removed` (listing removed), `on_loan` (an approved request covers `asOf`),
   `available` otherwise. Approving a request fails if it overlaps another
   approved, unreturned request for the same tool. Approving also auto-declines
   pending requests that overlap the approved range, in the same transaction.
6. **Listing deletion.** Owner delete and admin removal are soft deletes
   (`listing: { status: 'removed', removedBy, removedAt }`) so loan history stays
   intact. Pending requests on a removed tool are cancelled in the same
   transaction; an owner cannot delete a tool with an approved, unreturned loan
   (admin removal can, and the loan stays visible until returned).
7. **Outbox for notifications.** A request mutation writes an
   `automationEvents` row (`status: 'queued'`, stable `eventId`) and schedules an
   internal action in the same transaction. The action builds the minimal
   payload, signs it, POSTs to n8n, and records `delivered` or schedules a retry
   with exponential backoff (5 attempts, then `failed`). Failures are visible in
   the admin view and on the loan's activity. n8n de-duplicates on `eventId`.
8. **Signing.** One pure module, `shared/signing.ts`, implements the contract in
   the [n8n integration guide](../.agents/skills/lendloop-engineering/references/n8n-integration.md)
   with Web Crypto only (works in Convex, Node and tests). A shared test vector
   in `shared/signing.vectors.json` is used by the Convex tests and pasted into
   the n8n Code node tests in the README.
9. **Rate limits.** `@convex-dev/rate-limiter`: tool creation 20/hour/user,
   request creation 10/hour/user, HTTP endpoints for n8n 60/minute global.
   Exceeding a limit throws `ConvexError({ code: 'RATE_LIMITED' })`.
10. **Security headers.** `next.config.ts` sets CSP (allowing Clerk and the
    Convex URL only), `X-Content-Type-Options`, `Referrer-Policy`,
    `Permissions-Policy` and `frame-ancestors 'none'`. CSP is tested by a
    Playwright smoke run so a Clerk/Convex block is caught, not shipped.

## 4. Data model (`convex/schema.ts`)

All validators are shared from `convex/model/validators.ts`. Text limits are
enforced in validators and pure parse functions (name ≤ 80, description ≤ 500,
trimmed, non-empty).

### `users`

| Field             | Type                                                   | Notes                            |
| ----------------- | ------------------------------------------------------ | -------------------------------- |
| `tokenIdentifier` | string                                                 | From Clerk JWT; unique           |
| `name`            | string                                                 | Display name from token          |
| `email`           | string                                                 | Used only for notifications      |
| `role`            | `'user' \| 'admin'`                                    | Server-set only                  |
| `trustedLender`   | optional `{ markedBy: Id<'users'>, markedAt: number }` | Present means trusted; admin-set |

Indexes: `by_token` (`tokenIdentifier`).

### `tools`

| Field         | Type                                                                                                                                   | Notes                    |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `ownerId`     | `Id<'users'>`                                                                                                                          | Never returned publicly  |
| `name`        | string                                                                                                                                 |                          |
| `category`    | `'power_tools' \| 'hand_tools' \| 'garden' \| 'kitchen' \| 'camping' \| 'cleaning' \| 'other'`                                         | One source: `CATEGORIES` |
| `condition`   | `'new' \| 'good' \| 'fair' \| 'worn'`                                                                                                  |                          |
| `description` | string                                                                                                                                 |                          |
| `listing`     | `{ status: 'listed' } \| { status: 'removed', removedBy: Id<'users'>, removedAt: number, reason: 'owner_deleted' \| 'admin_removed' }` | Union, not flags         |
| `updatedAt`   | number                                                                                                                                 |                          |

Indexes: `by_owner` (`ownerId`), `by_listing_category` (`listing.status`,
`category`).

### `borrowRequests` (a request becomes a loan when approved)

| Field        | Type                  | Notes                                                                      |
| ------------ | --------------------- | -------------------------------------------------------------------------- |
| `toolId`     | `Id<'tools'>`         |                                                                            |
| `ownerId`    | `Id<'users'>`         | Denormalised for the incoming index; copied from the tool, never from args |
| `borrowerId` | `Id<'users'>`         |                                                                            |
| `startDate`  | `YYYY-MM-DD`          |                                                                            |
| `endDate`    | `YYYY-MM-DD`          | `>= startDate`, max 30 days                                                |
| `note`       | optional string ≤ 280 | Borrower's message to owner                                                |
| `state`      | union below           | One transition function                                                    |

`state` is a discriminated union:

```ts
| { status: 'pending' }
| { status: 'approved'; decidedAt: number }
| { status: 'declined'; decidedAt: number; reason: 'owner' | 'overlap' }
| { status: 'cancelled'; cancelledAt: number; by: 'borrower' | 'listing_removed' | 'expired' }
| { status: 'returned'; decidedAt: number; returnedAt: number }
```

Transitions (the only ones `transition()` allows):

| From       | To          | Who                                           |
| ---------- | ----------- | --------------------------------------------- |
| `pending`  | `approved`  | tool owner; fails on overlap                  |
| `pending`  | `declined`  | tool owner, or system on overlap              |
| `pending`  | `cancelled` | borrower; system on listing removal or expiry |
| `approved` | `returned`  | tool owner (lender confirms the tool is back) |

"Overdue" is derived: `status === 'approved' && endDate < todayUtc`. It is never
stored. "Mark returned" is owner-only because the lender is the party who can
confirm the tool came back; the borrower sees the state change.

Indexes: `by_tool_status` (`toolId`, `state.status`), `by_borrower`
(`borrowerId`), `by_owner` (`ownerId`), `by_status_end` (`state.status`,
`endDate`) for the overdue scan.

### `automationEvents` (outbox + activity log)

| Field            | Type                                                                                                                       | Notes                                                        |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `requestId`      | `Id<'borrowRequests'>`                                                                                                     |                                                              |
| `kind`           | `'request_notification' \| 'overdue_reminder'`                                                                             |                                                              |
| `idempotencyKey` | string                                                                                                                     | `notify:<requestId>:<status>`, `reminder:<requestId>:<date>` |
| `delivery`       | `{ status: 'queued', attempts } \| { status: 'delivered', at, attempts } \| { status: 'failed', at, attempts, errorCode }` | No error bodies or PII                                       |
| `createdAt`      | number                                                                                                                     |                                                              |

Indexes: `by_key` (`idempotencyKey`), `by_request` (`requestId`, `createdAt`),
`by_delivery_status` (`delivery.status`).

### `workflowFailures`

Written by the n8n error workflow through the signed failure endpoint:
`executionId` (idempotency key), `workflowName`, `failedNode`, `occurredAt`,
`errorCode`. No payloads or messages that may contain PII. Index `by_execution`.

## 5. Convex function surface

| Function                         | Kind                   | Access                                                       | Req           |
| -------------------------------- | ---------------------- | ------------------------------------------------------------ | ------------- |
| `tools.listPublic`               | query (unauth)         | anyone; listed tools → `{ name, category }`                  | PUB-2         |
| `users.ensureCurrent`            | mutation               | signed in                                                    | RBAC-2        |
| `users.me`                       | query                  | signed in; own role, trusted mark                            | RBAC-2        |
| `tools.list({ category, asOf })` | query                  | signed in; availability + owner display name + trusted badge | APP-5         |
| `tools.listMine`                 | query                  | signed in                                                    | APP-6         |
| `tools.create/update/remove`     | mutation               | owner (update/remove)                                        | APP-1, RBAC-1 |
| `requests.create`                | mutation               | signed in, not own tool, listed tool                         | APP-2         |
| `requests.approve/decline`       | mutation               | tool owner                                                   | APP-3         |
| `requests.cancel`                | mutation               | borrower, pending only                                       | RBAC-3        |
| `requests.markReturned`          | mutation               | tool owner, approved only                                    | APP-4         |
| `requests.listMine/listIncoming` | query                  | parties only; includes activity summary                      | APP-6, AUT-7  |
| `admin.removeTool`               | mutation               | admin                                                        | RBAC table    |
| `admin.listLoans`                | query (paginated)      | admin                                                        | RBAC table    |
| `admin.setTrustedLender`         | mutation               | admin                                                        | RBAC table    |
| `admin.listAutomationFailures`   | query                  | admin                                                        | AUT-6         |
| `admin.setRole`                  | internalMutation       | operator via CLI only                                        | RBAC-2        |
| `automation.deliver`             | internalAction         | scheduler                                                    | AUT-1         |
| `automation.*` (record/lookup)   | internalMutation/Query | scheduler / HTTP actions                                     | AUT-2, AUT-5  |
| `GET /n8n/overdue-loans`         | httpAction             | n8n, signed                                                  | AUT-2         |
| `POST /n8n/reminders`            | httpAction             | n8n, signed, idempotent                                      | AUT-2, AUT-5  |
| `POST /n8n/workflow-failures`    | httpAction             | n8n, signed, idempotent                                      | AUT-6         |

## 6. Integration contracts

### Convex → n8n: request notification (AUT-1, AUT-3)

`POST $N8N_REQUEST_WEBHOOK_URL`, signed with `N8N_WEBHOOK_SECRET`.

```json
{
  "eventId": "notify:<requestId>:approved",
  "type": "request.approved",
  "recipient": { "email": "…", "firstName": "…" },
  "tool": { "name": "Cordless drill" },
  "dates": { "start": "2027-01-10", "end": "2027-01-12" }
}
```

Recipient rules: `request.created` and `request.cancelled` go to the owner;
`request.approved`, `request.declined` and `request.returned` go to the
borrower. Nothing else crosses the boundary: no ids except `eventId`, no other
party's email, no description or note.

### n8n → Convex (AUT-2, AUT-5, AUT-6)

Signed with `CONVEX_WEBHOOK_SECRET`; method and path are part of the signature.

- `GET /n8n/overdue-loans` → `{ asOf, loans: [{ loanId, borrower: { email, firstName }, toolName, dueDate, daysOverdue }] }`.
  Bounded (`take(200)`), ordered by due date.
- `POST /n8n/reminders` body
  `{ idempotencyKey: "reminder:<loanId>:<asOf>", loanId, outcome: "sent" | "failed", errorCode? }`.
  Same key and same body → `200` with the existing record; same key with a
  different body → `409`. A loan that is no longer overdue → `409`
  `NOT_OVERDUE`, which the workflow treats as success-without-send.
- `POST /n8n/workflow-failures` body
  `{ executionId, workflowName, failedNode, errorCode }`, idempotent on
  `executionId`.

All endpoints verify the signature on the raw body before parsing, reject
timestamps outside ±5 minutes, return a generic `401` on any verification
failure, and log only the reason code.

## 7. n8n workflows (DEL-2)

| Workflow               | Trigger                   | Steps                                                                                                                                                            |
| ---------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `request-notification` | Webhook (Raw Body on)     | Verify HMAC (Code node, double-HMAC compare) → de-dup on `eventId` (workflow static data, 7-day TTL) → render template per `type` → Send Email (SMTP credential) |
| `overdue-reminders`    | Schedule, daily 08:00 UTC | Sign + GET overdue loans → split items → Send Email → sign + POST reminder outcome per loan                                                                      |
| `error-handler`        | Error Trigger             | Sign + POST to `/n8n/workflow-failures` → email operator (Mailpit)                                                                                               |

Both business workflows set `settings.errorWorkflow` to `error-handler`; HTTP
and email nodes use retry on fail (3 tries, 5 s wait); no `continueOnFail`.
Secrets come from n8n credentials (a custom "LendLoop HMAC" credential per
direction, SMTP credential); `N8N_BLOCK_ENV_ACCESS_IN_NODE` stays `true`.
`guard:n8n` must pass on every export.

## 8. Local stack: Docker (DEL-3)

`docker-compose.yml` runs everything except Next.js and Clerk (hosted):

| Service            | Image (pinned by digest in the task)  | Purpose                                                            |
| ------------------ | ------------------------------------- | ------------------------------------------------------------------ |
| `convex-backend`   | `ghcr.io/get-convex/convex-backend`   | Self-hosted Convex, so Convex can reach n8n on the compose network |
| `convex-dashboard` | `ghcr.io/get-convex/convex-dashboard` | Inspect data, run `admin:setRole`                                  |
| `n8n`              | `docker.n8n.io/n8nio/n8n`             | Workflows; named volume for `/home/node/.n8n`                      |
| `mailpit`          | `axllent/mailpit`                     | Catches all email; web UI on `:8025`                               |

- Ports bind to `127.0.0.1` only. Named volumes, no bind mounts of secrets.
- `NODE_FUNCTION_ALLOW_BUILTIN=crypto`, `N8N_ENCRYPTION_KEY` from `.env`,
  `GENERIC_TIMEZONE=UTC`, telemetry off.
- `npm run dev` runs `next dev` and `convex dev` against the self-hosted
  backend (`CONVEX_SELF_HOSTED_URL`, `CONVEX_SELF_HOSTED_ADMIN_KEY`).
- Alternative documented in the README: Convex Cloud dev deployment plus an
  n8n reachable over HTTPS (n8n Cloud or a tunnel).

Production target, documented not automated: Vercel (Next.js), Convex Cloud
production deployment, n8n Cloud or a hardened self-hosted n8n behind TLS.

## 9. Environment variables

| Name                                    | Where                 | Secret    | Purpose                       |
| --------------------------------------- | --------------------- | --------- | ----------------------------- |
| `NEXT_PUBLIC_CONVEX_URL`                | Next.js               | no        | Convex client URL             |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`     | Next.js               | no        | Clerk frontend                |
| `CLERK_SECRET_KEY`                      | Next.js               | yes       | Clerk server SDK (`proxy.ts`) |
| `CLERK_JWT_ISSUER_DOMAIN`               | Convex env            | no        | `auth.config.ts`              |
| `N8N_REQUEST_WEBHOOK_URL`               | Convex env            | no        | Notification webhook          |
| `N8N_WEBHOOK_SECRET`                    | Convex env + n8n cred | yes       | Convex → n8n HMAC             |
| `CONVEX_WEBHOOK_SECRET`                 | Convex env + n8n cred | yes       | n8n → Convex HMAC             |
| `CONVEX_SELF_HOSTED_URL` / `_ADMIN_KEY` | CLI (local only)      | yes (key) | Self-hosted Convex            |
| `N8N_ENCRYPTION_KEY`                    | compose `.env`        | yes       | n8n credential encryption     |

`.env.example` lists names with empty values. Convex reads its env vars in one
module (`convex/env.ts`) that fails closed with a clear error when one is
missing.

## 10. Testing strategy

- Pure modules (`convex/model/*`, `shared/*`): exhaustive Vitest unit tests.
- Convex functions: `convex-test` for every public function — the rightful
  caller succeeds; signed-out, other user and non-admin callers are denied —
  plus transaction rules (overlap, auto-decline, cascade on removal).
- HTTP actions: signature accepted/rejected matrix, replay window, idempotency
  (same key twice → one row; same key, different body → 409).
- UI: Testing Library for the display components' states (loading, empty,
  error, list), Playwright smoke for the public page and CSP.
- n8n: `guard:n8n` on every export; a documented manual run against Mailpit.

## 11. Working agreements for the tasks

- One task per branch and PR, in order; a task may start before the previous
  merges only if it does not depend on it.
- Implementation runs in cloud sessions. Anything needing real Clerk/Convex
  credentials (manual end-to-end check) is listed in the PR as a manual step,
  never faked.
- Merge each PR once `quality-agent` returns `VERDICT: pass` and CI is green.
- Each task updates the README section it affects, so DEL-3 grows with the code.

## 12. Tasks

Ordered by dependency. Sizes: S ≈ half a day, M ≈ a day, L ≈ two days.

### T1 — Scaffold the Next.js app, Tailwind and shadcn (M)

Covers APP-7, DEL-1. Depends on: nothing.

- Next.js 16 App Router, React 19, TypeScript, Tailwind v4, shadcn/ui init
  (neutral base colour, CSS variables), `lucide-react`.
- Extend tooling without loosening rules: `tsconfig` for `.tsx`/DOM (split app
  and scripts configs if needed), ESLint Next.js + React hooks + jsx-a11y
  configs, Prettier Tailwind plugin. `components/ui/**` gets lint overrides
  only where shadcn code conflicts with functional rules, each justified in a
  comment.
- `next.config.ts` with security headers (CSP placeholder origins filled in
  T2), `poweredByHeader: false`.
- Root layout, site header and footer, light/dark theme, `not-found` and
  `error` boundaries.

Acceptance criteria:

- [ ] `npm run quality:agent` runs the `build` gate and every gate is green.
- [ ] No existing lint rule is relaxed for app code.
- [ ] Response headers include CSP, `X-Content-Type-Options: nosniff`,
      `Referrer-Policy`, `frame-ancestors 'none'` (unit test on the config).
- [ ] Engineering skill architecture table updated to the real layout.

### T2 — Local stack: Docker Compose, Convex and env (M)

Covers DEL-3. Depends on: T1.

- `docker-compose.yml` per section 8 (images pinned by digest, ports on
  `127.0.0.1`, named volumes, healthchecks).
- `convex/` initialised with committed `_generated`, `convex/env.ts`
  (fail-closed env reader), `.env.example`, `npm run dev` / `dev:stack`
  scripts.
- README: local setup from clone to running stack.

Acceptance criteria:

- [ ] `docker compose config` validates; `docker compose up` starts all four
      services healthy (verified in the cloud session where Docker is
      available, otherwise documented as a manual check in the PR).
- [ ] `convex/env.ts` throws a clear, secret-free error for a missing variable
      (unit test).
- [ ] `guard:secrets` passes; `.env*` except `.env.example` is git-ignored.

### T3 — Clerk auth, users and the authorization core (L)

Covers RBAC-1, RBAC-2, PUB-3. Depends on: T2.

- `@clerk/nextjs` with `ClerkProvider`, `proxy.ts` protecting `/app(.*)`,
  `ConvexProviderWithClerk`, `convex/auth.config.ts`.
- `users` table, `users.ensureCurrent`, `users.me`, `admin.setRole`
  (internal).
- `convex/model/authz.ts` helpers and the `userQuery`/`userMutation`/
  `adminQuery`/`adminMutation` wrappers; lint rule restricting raw
  `query`/`mutation` imports.
- Sign-in/up pages (Clerk components), signed-in shell with user menu.

Acceptance criteria:

- [ ] Signed-out calls to any wrapper-based function throw `UNAUTHENTICATED`
      (`convex-test`).
- [ ] A role in args is impossible (validators reject it) and `setRole` is not
      reachable via `api.*` (test).
- [ ] Demoting an admin takes effect on the next call (test).
- [ ] `ensureCurrent` is idempotent and takes name/email only from the token.
- [ ] `/app/*` redirects signed-out visitors to sign-in.

### T4 — Domain model: pure rules (M)

Covers APP-2..APP-5 rules. Depends on: T1 (can run in parallel with T2/T3).

- `convex/model/`: `CATEGORIES`, `CONDITIONS`, text parsers, date helpers
  (`parseIsoDate`, `todayUtc`, `rangesOverlap`, `daysBetween`), request
  `transition()`, `deriveAvailability()`, `isOverdue()`, recipient selection
  for notifications.

Acceptance criteria:

- [ ] Every transition in the table is allowed and every other pair rejected
      (table-driven test over all status pairs).
- [ ] Overlap tests cover touching ranges, containment and single-day loans.
- [ ] Date validation rejects end before start, past start, ranges over 30
      days and invalid dates such as `2027-02-30`.
- [ ] No module in `convex/model/` imports Convex server code.

### T5 — Tools backend (M)

Covers PUB-2, APP-1, APP-5, APP-6, RBAC-1. Depends on: T3, T4.

- `tools` table and indexes; `tools.listPublic`, `tools.list`,
  `tools.listMine`, `tools.create`, `tools.update`, `tools.remove` (soft,
  guarded against active loans once T7 adds requests; T7 adds the cascade).
- Rate limiter component wired for creation.

Acceptance criteria:

- [ ] `listPublic` returns only `{ name, category }` for listed tools; a test
      asserts the exact key set, so an added field fails it.
- [ ] Another user's `update`/`remove` returns `NOT_FOUND`; owner succeeds.
- [ ] Category filter uses the index (no `.filter` on tables).
- [ ] Creating past the rate limit throws `RATE_LIMITED`.

### T6 — Public landing page (S)

Covers PUB-1, PUB-2, PUB-3. Depends on: T3, T5.

- shadcn hero block with "LendLoop" and the tagline, public tool grid (name and
  category badge), "Sign in to lend or borrow" button opening Clerk sign-in;
  signed-in visitors get "Go to dashboard".
- Loading, empty and error states.

Acceptance criteria:

- [ ] Page renders the tool list from Convex with no owner data in the network
      payload (Playwright smoke inspects the response).
- [ ] Button starts the Clerk flow; an axe accessibility check in the
      Playwright smoke reports no violations.

### T7 — Borrow requests backend (L)

Covers APP-2, APP-3, APP-4, APP-6, RBAC-3. Depends on: T5.

- `borrowRequests` table; `requests.create/approve/decline/cancel/markReturned`,
  `requests.listMine`, `requests.listIncoming`; auto-decline of overlapping
  pending requests on approve; cascade from tool removal; daily cron expiring
  pending requests whose start date has passed.

Acceptance criteria:

- [ ] Borrowing your own tool, a removed tool, or overlapping dates is rejected.
- [ ] Only the owner approves/declines/marks returned; only the borrower
      cancels; a third user gets `NOT_FOUND` for each (`convex-test` matrix).
- [ ] Two overlapping approvals cannot both succeed (second fails).
- [ ] Views return only requests where the caller is a party, with the minimum
      fields each view renders.

### T8 — Signed-in UI: tools and listings (M)

Covers APP-1, APP-5, APP-6, APP-7. Depends on: T5.

- `/app/tools`: card grid with availability badge and category filter
  (shadcn `ToggleGroup`/`Select`), Trusted Lender badge.
- `/app/listings`: "My listings" table, create/edit sheet with shadcn `Form`,
  delete with confirm `AlertDialog`.
- Sidebar navigation from the shadcn sidebar block.

Acceptance criteria:

- [ ] Form errors mirror server validation; server errors map to friendly
      messages without internal codes.
- [ ] Edit/delete controls appear only on own listings (and the server still
      enforces it, covered in T5).
- [ ] Display components tested for loading, empty, error and populated states.

### T9 — Signed-in UI: requests (M)

Covers APP-2, APP-3, APP-4, APP-6. Depends on: T7, T8.

- Borrow dialog with shadcn date-range `Calendar` (unavailable ranges
  disabled), "My requests" and "Incoming requests" tables with status badges,
  approve/decline/cancel/mark-returned actions, overdue highlighting.

Acceptance criteria:

- [ ] Each action shows pending, success and error feedback; double submit is
      prevented.
- [ ] Overdue loans are visibly marked using the derived rule.
- [ ] Behaviour tests for the dialog's validation and each table's actions.

### T10 — Admin (M)

Covers the admin rows of the RBAC table. Depends on: T7, T8.

- `admin.removeTool`, `admin.listLoans` (paginated, filter by status),
  `admin.setTrustedLender`; `/app/admin` with tabs for loans, listings and
  users; admin nav item only for admins.

Acceptance criteria:

- [ ] Every admin function denies a `user` and a signed-out caller (test).
- [ ] Removing a listing records `admin_removed` and cancels pending requests.
- [ ] Trusted Lender mark shows on that lender's tools for all signed-in users.

### T11 — Signing module and notification outbox (L)

Covers AUT-1, AUT-3, AUT-4, AUT-5, AUT-6. Depends on: T7.

- `shared/signing.ts` (sign, verify, canonical string) with shared test vectors.
- `automationEvents` table; request mutations enqueue events; internal action
  delivers with backoff (5 attempts) and records outcome; payload builder per
  section 6.

Acceptance criteria:

- [ ] Signing tests: valid, wrong secret, tampered body, stale and non-integer
      timestamp, missing header, other method or path.
- [ ] Payload builder test asserts the exact key set for each event type.
- [ ] Retries stop after 5 attempts and leave a `failed` row; a duplicate
      enqueue with the same key creates no second row.
- [ ] Missing `N8N_WEBHOOK_SECRET` fails closed and records `failed`, not
      `delivered`.

### T12 — Convex HTTP endpoints for n8n (M)

Covers AUT-2, AUT-3, AUT-5, AUT-6. Depends on: T11.

- `convex/http.ts`: `GET /n8n/overdue-loans`, `POST /n8n/reminders`,
  `POST /n8n/workflow-failures`; `workflowFailures` table; rate limit.

Acceptance criteria:

- [ ] Each endpoint returns 401 for every bad-signature case before parsing.
- [ ] Same reminder key twice → one row, second call `200` with the same
      record; same key, different body → `409`.
- [ ] Overdue response contains exactly the documented fields.

### T13 — n8n workflows (L)

Covers AUT-1, AUT-2, AUT-3, AUT-4, AUT-6, DEL-2. Depends on: T2, T11, T12.

- Build the three workflows in the compose n8n, export to `n8n/workflows/`,
  README import and credential steps (including re-linking
  `settings.errorWorkflow`).

Acceptance criteria:

- [ ] `guard:n8n` passes; exports contain no secrets, `pinData` or inline
      credentials.
- [ ] End-to-end run in the local stack: a request status change produces one
      email in Mailpit; replaying the same webhook produces none; a forged
      signature is rejected.
- [ ] Running the reminder workflow twice on the same day sends one reminder
      per overdue loan and writes one record each.
- [ ] Forcing a failure produces a `workflowFailures` row and an operator email.

### T14 — Automation activity on loans (S, bonus)

Covers AUT-7. Depends on: T9, T12.

- Activity timeline on each request/loan ("Owner notified 3 hours ago",
  "Reminder sent 2 days ago", "Notification failed"), admin failures tab.

Acceptance criteria:

- [ ] Parties see only their loan's activity; admins see all.
- [ ] Relative times render from the stored timestamp with an absolute-time
      tooltip; failed delivery is shown, never hidden.

### T15 — README, hardening and release check (M)

Covers DEL-3 and a final security pass. Depends on: all.

- README: architecture diagram, setup, environment variables, security and
  data-minimisation decisions, admin bootstrap, production deployment notes.
- Playwright smoke in CI (public page, CSP, sign-in redirect).
- Full-repo `quality-agent` run and `security-review` over the whole app.

Acceptance criteria:

- [ ] A new developer can go from clone to a working local stack using only
      the README (dry run in a clean cloud session).
- [ ] Every requirement ID maps to the code or test that satisfies it (a table
      in the README).
- [ ] Full-repo quality-agent `VERDICT: pass`.

## 13. Open questions

None block T1–T4. Decide before the task that needs it:

1. **Clerk application (T3).** Use John's existing Clerk app or create a new
   one; the cloud sessions need a development instance's keys as environment
   secrets to run anything beyond unit tests.
2. **Notification channel (T13).** Plan uses email through SMTP (Mailpit
   locally). Slack or Discord can be added later as another n8n branch.
