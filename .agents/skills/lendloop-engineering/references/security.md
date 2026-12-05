# Security model

Security is the highest-priority review area. This file is the LendLoop threat
model and checklist; [OWASP Top 10:2025](owasp-2025.md) is the generic list
every security review also accounts for.

## Assets

- Users' personal data: name, email, contact details, borrowing history.
- Who owns which tool (hidden from the public page).
- Roles (`admin`, `user`) and the "Trusted Lender" mark an admin sets on a
  lender.
- Secrets: Clerk secret key, Convex deploy key, both webhook HMAC secrets, any
  notification provider token (email/Slack/Discord).

## Trust boundaries

| Boundary                          | Control                                                             |
| --------------------------------- | ------------------------------------------------------------------- |
| Browser → Next.js                 | Clerk middleware for signed-in routes; no secrets in client bundles |
| Browser → Convex public functions | Clerk JWT verified by Convex; arg validators; per-function authz    |
| Convex → n8n webhook              | HMAC signature + timestamp; minimal payload; event id               |
| n8n → Convex HTTP actions         | HMAC verified before parsing; replay window; idempotency key        |
| n8n → notification channel        | Credentials in n8n credential store only                            |

## Checklist

### Access control (A01)

- Every public Convex function authenticates first and authorizes against the
  stored record. Check each new function, and each changed one, for IDOR: can a
  caller pass someone else's tool, request or loan id?
- Admin-only actions (remove any listing, view all loans, set Trusted Lender)
  call `requireAdmin`. Role never comes from args or client state.
- Approve/decline: only the tool owner. Return: only the loan's parties as the
  design allows. Borrow: not your own tool.
- The public tool query returns available tools only, with name and category
  (PUB-2). No owner fields and no ids that lead to the owner.
- Next.js routes and Server Actions re-check auth; middleware alone is not
  enough for data access.

### Data minimisation

- Query `returns` shapes and n8n payloads contain only the fields the consumer
  uses. Watch for spreading whole documents (`...tool`, `...user`) into a
  response.
- Logs contain ids and event types, never emails, tokens, signatures or bodies.

### Injection and output (A05)

- No `dangerouslySetInnerHTML`, `eval`, `new Function`, or string-built queries.
- User text (tool name, description) is rendered as text and length-limited by
  validators.
- URLs from user input are not fetched server-side (SSRF) and are not used
  unvalidated as `href`.

### Webhooks and secrets (A04, A07, A08)

- Signing contract in [n8n integration](n8n-integration.md) is followed in both
  directions: method and path bound into the signature, verify before parse, raw
  body, replay window, constant-time compare.
- No secret in source, tests, fixtures, logs, error messages or exported
  workflow JSON. `.env*` files other than `.env.example` are git-ignored, and so
  is n8n's local data directory (it holds the encryption key and credentials).
- A new `pragma: allowlist secret` marker needs a human's sign-off.
- Separate secrets per direction; a missing secret fails closed.

### Configuration (A02)

- Security headers (CSP, `X-Content-Type-Options`, `Referrer-Policy`,
  `frame-ancestors`) set in Next.js config.
- Errors shown to users are generic; stack traces and internal codes stay in
  server logs.

### Abuse and design (A06, A10)

- State transitions validated server-side; impossible transitions rejected.
- Rate-limit request creation and the HTTP endpoints where abuse is plausible.
- Exceptions are handled where they occur; nothing fails open; no empty catch.

### Supply chain (A03)

- New dependencies are justified, maintained, and pinned via the lockfile;
  `npm audit --audit-level=high` passes. Prefer the platform or an existing
  dependency over a new one.
- GitHub Actions are pinned to a full commit SHA with a `# vX.Y.Z` comment
  (Dependabot keeps them current). Downloaded binaries are checked against a
  hash pinned in the workflow, not one fetched from the same release.

## Comparing secrets

Never compare a secret, token or signature with `===` or a byte loop: the early
exit leaks how many leading bytes matched. Prefer the platform's verify
primitive (`crypto.subtle.verify` for HMAC). Where you must compare two digests
yourself, hash both with SHA-256 (or HMAC them with a random per-process key)
and compare the hashes, so the timing of the compare reveals nothing about the
secret. `crypto.timingSafeEqual` throws on length mismatch, which leaks length;
if used, hash first so lengths are always equal. Add a short comment explaining
the choice so it is not "simplified" later.

## Severity

A confirmed issue that lets a user read or change data they do not own, act
beyond their role, forge or replay a webhook, or leak a secret or PII is a
**blocker**. Report the prerequisites and the affected flow, never the secret
value.
