# Convex ↔ n8n integration

Both directions cross a trust boundary, so both are signed, verified,
idempotent and observable.

## Signing contract (both directions)

- Algorithm: HMAC-SHA256 over
  `"v1.<timestamp>.<METHOD>.<path>.<raw body>"` with a shared secret. Binding
  the method and path stops a signature captured for one endpoint being
  replayed against another. Headers: `X-LendLoop-Timestamp` (unix seconds, a
  strict integer) and `X-LendLoop-Signature` (`v1=<hex digest>`). One secret per
  direction (`N8N_WEBHOOK_SECRET` for Convex → n8n, `CONVEX_WEBHOOK_SECRET` for
  n8n → Convex) so one leak does not compromise both. `<METHOD>` is upper case;
  `<path>` is the URL pathname as the receiver sees it, without the query string
  and without trailing-slash normalisation. Both sides share one test vector.
- The receiver verifies **before** parsing or acting on the body, using the
  exact raw bytes. Reject when the signature is missing or malformed, when it
  does not match, or when the timestamp is not a strict integer or is more than
  5 minutes from now (replay window). Write endpoints also reject a reused
  idempotency key with a different body. Respond with a generic 401; log the
  reason without the secret or the body.
- Compare without a timing oracle. In Convex use
  `crypto.subtle.verify('HMAC', key, signature, data)`, which compares inside
  the platform. Where only string digests are available (an n8n Code node),
  hash both values again and compare the hashes (double-HMAC), and add a comment
  saying why so nobody "simplifies" it to `===`. See
  [security](security.md#comparing-secrets).
- Signing and verification are pure functions with unit tests, including a
  wrong secret, a tampered body, a stale or non-integer timestamp, a missing
  header, and a signature made for another method or path.

## n8n specifics

- Verify on raw bytes: enable the Webhook node's **Raw Body** option. Never
  re-serialise `$json.body` to verify; key order and whitespace will differ.
- Code nodes need `NODE_FUNCTION_ALLOW_BUILTIN=crypto` to use `crypto`.
- Keep secrets in n8n **credentials** (for example a Header Auth or custom
  credential). Prefer them over `$env`: recent n8n versions block environment
  access in nodes by default (`N8N_BLOCK_ENV_ACCESS_IN_NODE`).
- n8n's data directory holds the instance encryption key and every stored
  credential. Use a named Docker volume, or a git-ignored folder (`.n8n/`,
  `n8n/data/` are ignored).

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

- No secrets: credentials are referenced by n8n credential id/name and values
  come from n8n credentials. `npm run guard:n8n` fails on literal secrets in
  sensitive parameters (including fixed text inside `=` expressions), secret-like
  literals in Code nodes, inline credential data, and any `pinData`.
- Every workflow sets an error workflow (`settings.errorWorkflow`) and HTTP
  nodes enable retry on fail with a bounded count and wait.
- The error workflow records or alerts on failures so a failed run is visible.
- Export one workflow per file (`n8n export:workflow --all --separate`), then
  review the diff: exports can carry pinned sample data and instance-specific
  ids. `settings.errorWorkflow` holds an instance-specific id, so the README's
  import steps must say how to re-link it after import.
- Failures must stop the workflow so the error workflow runs: `guard:n8n`
  rejects `continueOnFail` and any `onError` other than `stopWorkflow`, except
  `continueErrorOutput` inside the error workflow on a node whose error output
  leads to existing nodes (the operator alert uses it so an SMTP outage still
  records the failure in Convex).
