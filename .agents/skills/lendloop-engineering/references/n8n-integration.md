# Convex ↔ n8n integration

Both directions cross a trust boundary, so both are signed, verified,
idempotent and observable.

## Signing contract (both directions)

- Algorithm: HMAC-SHA256 over `"<timestamp>.<raw body>"` with a shared secret.
  Headers: `X-LendLoop-Timestamp` (unix seconds) and
  `X-LendLoop-Signature` (`v1=<hex digest>`). One secret per direction
  (`N8N_WEBHOOK_SECRET` for Convex → n8n, `CONVEX_WEBHOOK_SECRET` for
  n8n → Convex) so one leak does not compromise both.
- The receiver verifies **before** parsing or acting on the body, using the
  exact raw bytes. Reject when the signature is missing or malformed, when it
  does not match, or when the timestamp is more than 5 minutes from now
  (replay window). Respond with a generic 401; log the reason without the
  secret or the body.
- Compare without a timing oracle. In Convex use
  `crypto.subtle.verify('HMAC', key, signature, data)`, which compares inside
  the platform. Where only string digests are available (an n8n Code node),
  hash both values again and compare the hashes (double-HMAC), and add a comment
  saying why so nobody "simplifies" it to `===`. See
  [security](security.md#comparing-secrets).
- Signing and verification are pure functions with unit tests, including a
  wrong secret, a tampered body, a stale timestamp and a missing header.

## Convex → n8n (request notifications)

- Triggered from a mutation via `ctx.scheduler.runAfter(0, internal…)`, so the
  mutation commits first and the HTTP call happens in an internal action.
- The payload carries only what the notification needs: event type, request id,
  status, tool name, the recipient's contact detail, dates. No full documents,
  no tokens, no unrelated PII.
- Each event has an `eventId` (stable across retries) so n8n can de-duplicate.
- Retries with backoff on network errors and 5xx; give up after a bounded
  number of attempts and record the failure where it is visible (an
  `automationEvents` row with status `failed`), never silently.

## n8n → Convex (overdue reminders)

- Convex exposes `httpAction` endpoints in `convex/http.ts`: one to fetch overdue
  loans, one to write back reminder status. Both verify the signature first and
  call `internal.*` functions only.
- The overdue endpoint returns the minimum: loan id, borrower contact for the
  reminder, tool name, due date.
- Write-backs are **idempotent**: the request includes an idempotency key (for
  example `reminder:<loanId>:<yyyy-mm-dd>`). The mutation looks it up through
  an index and returns the existing record instead of inserting a duplicate.
  Retrying the same call any number of times yields one record.

## Workflow hygiene (exported JSON in `n8n/workflows/`)

- No secrets: credentials are referenced by n8n credential id/name, and values
  come from n8n credentials or `$env`. `npm run guard:n8n` fails on literal
  secrets in sensitive parameters and on any `pinData`.
- Every workflow sets an error workflow (`settings.errorWorkflow`) and HTTP
  nodes enable retry on fail with a bounded count and wait.
- The error workflow records or alerts on failures so a failed run is visible.
- Export with the n8n CLI or UI, then review the diff: exports can carry pinned
  sample data and instance-specific ids.
