# LendLoop

Borrow what you need. Lend what you don't.

A neighbourhood tool-lending board built with Next.js, Clerk, Convex and n8n.

## Local setup

Everything except Next.js and Clerk runs in Docker: a self-hosted Convex
backend and dashboard, n8n, and Mailpit, which catches all email. Every port
binds to `127.0.0.1`.

Prerequisites: Node 24 (`nvm use`), Docker with Compose v2, `openssl`, and a
Clerk development instance.

1. **Install.**

   ```bash
   nvm use
   npm install
   cp .env.example .env.local
   ```

2. **Create the local secrets.** The n8n encryption key lives in a file outside
   the repository, so it can never be committed:

   ```bash
   mkdir -p ~/.config/lendloop
   openssl rand -hex 32 > ~/.config/lendloop/n8n-encryption-key
   chmod 600 ~/.config/lendloop/n8n-encryption-key
   openssl rand -hex 32   # paste as INSTANCE_SECRET in .env.local
   ```

   Set `N8N_ENCRYPTION_KEY_FILE` in `.env.local` to the key file's absolute
   path, for example `/Users/you/.config/lendloop/n8n-encryption-key`.

3. **Start the stack.** `npm run dev:stack` waits until every service is
   healthy.

   ```bash
   npm run dev:stack
   npm run convex:admin-key   # paste as CONVEX_SELF_HOSTED_ADMIN_KEY in .env.local
   ```

4. **Fill in the rest of `.env.local`.** Set `NEXT_PUBLIC_CONVEX_URL` to
   `http://127.0.0.1:3210`, and add the Clerk publishable and secret keys.
   Then create the Convex variables file and connect Convex to Clerk (see
   [Clerk](#clerk) below) by setting `CLERK_JWT_ISSUER_DOMAIN` in it:

   ```bash
   cp .env.convex.example .env.convex.local
   ```

5. **Run the app.** `npm run dev` first copies `.env.convex.local` to the
   Convex deployment (see [Convex variables](#convex-variables)). It then runs
   `convex dev`, which pushes the functions and regenerates `convex/_generated`,
   and starts Next.js on <http://localhost:3000> once the first push succeeds.

| Service          | URL                     | Notes                                   |
| ---------------- | ----------------------- | --------------------------------------- |
| App              | <http://localhost:3000> | `npm run dev`                           |
| Convex API       | <http://127.0.0.1:3210> | HTTP actions on `:3211`                 |
| Convex dashboard | <http://127.0.0.1:6791> | Sign in with the admin key              |
| n8n              | <http://127.0.0.1:5678> | Create the owner account on first visit |
| Mailpit          | <http://127.0.0.1:8025> | Every email n8n sends lands here        |

`npm run dev:stack:down` stops the stack and keeps its data volumes.

`docker-compose.yml` is for local development only, not a production
template: n8n runs over plain HTTP without secure cookies, and the Mailpit UI
and n8n's first-visit owner signup are open to anyone on the machine. Claim
the n8n owner account right after the first `npm run dev:stack`.

### Clerk

1. In the Clerk dashboard, create a JWT template named **`convex`** (Clerk's
   Convex preset). Its claims must include `email`, `email_verified` and
   `given_name`, for example:

   ```json
   {
     "email": "{{user.primary_email_address}}",
     "email_verified": "{{user.email_verified}}",
     "given_name": "{{user.first_name}}"
   }
   ```

2. Set `CLERK_JWT_ISSUER_DOMAIN` in the Convex environment to the template's
   issuer (the Clerk Frontend API URL). `convex/auth.config.ts` fails to load
   without it.

After sign-in, the app calls `users.ensureCurrent`, which creates the caller's
`users` row from the verified token. Users without a verified email are
refused, and a missing first name shows as "Neighbour".

### First admin

Roles live on the `users` row and only an operator can change them. Sign in
once, then run:

```bash
npx convex run admin:setRole '{"email":"you@example.com","role":"admin"}'
```

The change applies on the next call: admin checks read the row every time.

### Seed data

`npm run seed` fills a development deployment with realistic neighbours, tools
and requests generated with [Faker](https://fakerjs.dev). Opt the deployment in
first with `LENDLOOP_SEED_ENABLED=true` in `.env.convex.local` and
`npm run env:convex`; the seed mutation refuses on any deployment that has not:

```bash
npm run env:convex
npm run seed                          # 24 users, Faker seed 42
npm run seed -- --users 60 --seed 7   # 5 to 100 users, any seed
```

- The same seed and day give the same data, and running it again on a seeded
  deployment changes nothing.
- Seeded users have `@example.test` emails (a reserved, non-routable domain)
  and no Clerk account, so nobody can sign in as them.
- Each user owns one to four tools. Every run includes an overdue loan, a
  current loan, and returned, pending and declined requests.
- Requests are inserted directly, so seeding itself sends no notifications.
  Afterwards the app treats them like any other: the daily run sends reminders
  for seeded overdue loans, and pending requests that are still pending on
  their start date expire with a notification. Keep a seeded deployment's n8n
  pointed at Mailpit.

### Alternative: Convex Cloud

Skip `convex-backend` and `convex-dashboard`, delete the
`CONVEX_SELF_HOSTED_URL` and `CONVEX_SELF_HOSTED_ADMIN_KEY` lines from
`.env.local` (the CLI otherwise targets the local backend), run
`npx convex dev` once to create a development deployment, and set `NEXT_PUBLIC_CONVEX_URL` to its
`https://<deployment>.convex.cloud` URL. n8n then has to be reachable from
Convex Cloud over HTTPS (n8n Cloud or a tunnel), because Convex Cloud cannot
reach a container on your machine.

### Environment variables

| Name                                | Where                 | Secret      | Purpose                                         |
| ----------------------------------- | --------------------- | ----------- | ----------------------------------------------- |
| `NEXT_PUBLIC_CONVEX_URL`            | `.env.local`          | no          | Convex client URL                               |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local`          | no          | Clerk frontend                                  |
| `CLERK_SECRET_KEY`                  | `.env.local`          | yes         | Clerk server SDK                                |
| `CONVEX_SELF_HOSTED_URL`            | `.env.local`          | no          | Convex CLI target, local stack only             |
| `CONVEX_SELF_HOSTED_ADMIN_KEY`      | `.env.local`          | yes         | Convex CLI admin key, local stack only          |
| `INSTANCE_SECRET`                   | `.env.local`          | yes         | Self-hosted Convex instance secret              |
| `N8N_ENCRYPTION_KEY_FILE`           | `.env.local` (a path) | the file is | n8n credential encryption key                   |
| `CLERK_JWT_ISSUER_DOMAIN`           | Convex env            | no          | Verifies Clerk tokens in Convex                 |
| `N8N_REQUEST_WEBHOOK_URL`           | Convex env            | no          | n8n notification webhook (`https` if not local) |
| `N8N_WEBHOOK_SECRET`                | Convex env, n8n       | yes         | Convex → n8n HMAC secret                        |
| `CONVEX_WEBHOOK_SECRET`             | Convex env, n8n       | yes         | n8n → Convex HMAC secret                        |
| `LENDLOOP_SEED_ENABLED`             | Convex env (dev only) | no          | `true` allows `npm run seed`; never set in prod |

Convex reads its variables only in `convex/env.ts`. A missing or invalid value
fails closed with an error that names the variable and never shows its value.

### Convex variables

Convex functions run on the Convex backend, so they read variables stored on
the deployment, not files in this folder. For development, keep them in
`.env.convex.local` (git-ignored; start from `.env.convex.example`), and
`npm run dev` copies them to the deployment before it starts. Run
`npm run env:convex` to sync without starting the app. It prints names, never
values:

```text
Convex env: synced CLERK_JWT_ISSUER_DOMAIN, CONVEX_WEBHOOK_SECRET, N8N_REQUEST_WEBHOOK_URL, N8N_WEBHOOK_SECRET from .env.convex.local
  set on the deployment but not in .env.convex.local: OLD_FLAG
```

It also reports required variables the deployment lacks, blank entries the
deployment still has (a blank value is skipped, never cleared; use
`npx convex env remove <NAME>`), names no Convex function reads (usually a
typo, and never copied), and HMAC secrets that differ from the copies n8n reads
in `.env.local`. Changes made while `npm run dev` runs take effect on the next
`npm run env:convex`.

The sync needs the deployment to be reachable, so start the stack first; if
the Convex CLI fails, it says which names were not synced and `npm run dev`
stops. It only syncs a target labelled for development, as the Convex CLI
writes them: a self-hosted backend on `localhost`, `127.0.0.1` or `[::1]`, or a
`dev:`, `local:` or `anonymous:anonymous-` deployment or deploy key. Anything
else, including a production key in `.env` or the shell, or a target line the
script cannot parse, is refused before any change. The label is trusted: a
loopback port-forward to a remote backend, or a hand-edited `dev:` pin naming
a production deployment, is not detected. Set production variables in the Convex dashboard
or with `npx convex env set --prod`.

## Development

`npm run build` builds the production app, and `npm run quality:agent` runs
every quality gate.

### Security headers

Every page gets a per-request nonce Content Security Policy from `proxy.ts`.
Scripts run only with that nonce, and connections are allowed only to this
origin, Clerk and Convex. `next.config.ts` adds `nosniff`, a referrer policy,
framing denial, a permissions policy and, in production, HSTS. The
`X-Powered-By` header is off.

### Notification delivery and request signing

Every request status change, and every new request, adds one row to the
`automationEvents` outbox in the same transaction, keyed by
`notify:<requestId>:<status>[:<reason>]`, so a retried mutation never notifies
twice. Once the mutation commits, `automation.deliver` POSTs a minimal payload
(event key, type, reason, the recipient's email and first name, tool name and
dates; no ids other than the event key, which contains the request id, and no
notes or details of the other party) to `N8N_REQUEST_WEBHOOK_URL`.

- n8n answers `200` only after it has sent the email and completed the event.
- `429`, `5xx` and network errors are retried after 1, 5, 15 and 30 minutes, five
  attempts in all, then recorded as `failed`. Any other status, such as `401` on
  a bad signature, is recorded as `failed` at once. Redirects are not followed.
- A missing or invalid webhook URL or secret fails closed as `config_missing`.
- A row n8n holds a live claim on is never marked failed. When a claim's
  15-minute lease ends without a completion, the row goes back to `queued` for
  Convex's next retry. If n8n has not completed a row one lease after
  answering `200`, or when its claim's lease ends after the last attempt gave
  up, it becomes `lease_expired`, even when the last attempt failed for another
  reason: the final state is that n8n
  never confirmed the send. A later completion of a row n8n had claimed still
  moves it to `delivered`.
- Error codes are stored; response bodies and personal data never are.

Both directions sign with HMAC-SHA256 over
`v1.<timestamp>.<METHOD>.<path>.<raw body>`, sent as `X-LendLoop-Timestamp`
(unix seconds) and `X-LendLoop-Signature` (`v1=<hex>`). Receivers reject a
timestamp more than five minutes from their clock. `N8N_WEBHOOK_SECRET` signs
Convex → n8n and `CONVEX_WEBHOOK_SECRET` signs n8n → Convex, so one leak does not
expose both directions.

To check an n8n Code node by hand, sign each vector in
[`convex/model/signing.vectors.json`](convex/model/signing.vectors.json) with
its `secret` and compare the result with its `signature`. The vector secret is
public test data; never use it in a deployment.

### Endpoints for n8n

n8n calls four Convex HTTP endpoints, all `POST` with the whole input in the
signed JSON body, at `https://<deployment>.convex.site` (locally
`http://convex-backend:3211` from the compose network).

| Path                       | Body                                                                                      | Answer                                                                                                         |
| -------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `/n8n/deliveries/claim`    | `{ kind: 'request_notification', eventKey }` or `{ kind: 'overdue_reminder', requestId }` | `{ decision: 'proceed' \| 'skip' \| 'busy', eventKey }`                                                        |
| `/n8n/deliveries/complete` | `{ eventKey }`                                                                            | `{ eventKey, status: 'delivered', deliveredAt }`                                                               |
| `/n8n/overdue-loans`       | `{ cursor: string \| null }`                                                              | `{ asOf, loans: [{ requestId, borrower: { email, firstName }, toolName, dueDate, daysOverdue }], nextCursor }` |
| `/n8n/workflow-failures`   | `{ executionId, workflowName, failedNode, errorCode }`                                    | `{ executionId, status: 'recorded' }`                                                                          |

- Every request is checked before its body is decoded: no query string, at
  most 16 KiB, then the signature over the raw bytes with
  `CONVEX_WEBHOOK_SECRET`. A failure gets a generic `401` and is logged by
  reason code only. Bodies with unknown keys or invalid values get `400`.
- Rate limits count only signed calls, per endpoint: claim and complete 1,000
  a minute, the others 60 a minute (`429` beyond that). Forged traffic cannot
  use them up.
  Forged traffic itself is not rate limited: it is rejected after one bounded
  read and one HMAC, and anything beyond that is left to the platform's limits.
- Any other failure inside an endpoint, such as a cursor Convex does not
  recognise, answers a generic `500` and is logged in Convex by error name, so
  the n8n error workflow sees a failed run.
- Use two different random values for `CONVEX_WEBHOOK_SECRET` and
  `N8N_WEBHOOK_SECRET`, so a leak of one does not expose the other direction.
- A reminder's key is derived on the server as
  `reminder:<requestId>:<today>`, so a second run on the same day gets `skip`
  once the first one completed. A loan due today is not overdue. The list is
  read for the current day on each page, so schedule the daily run well away
  from midnight.
- Completing an event twice returns the same record. An event no run claimed
  cannot be completed (`409`).
- `errorCode` must be one of `SMTP_FAILED`, `CONVEX_HTTP_FAILED`,
  `CODE_FAILED`, `TRIGGER_FAILED` or `UNKNOWN`. Error messages are never
  accepted, because they can carry email addresses or response bodies. A
  repeated `executionId` with a different body gets `409`.

### n8n workflows

Four workflows are exported in [`n8n/workflows/`](n8n/workflows/):

| Workflow                | Trigger                       | What it does                                                                                                               |
| ----------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `request-notification`  | Webhook from Convex           | Verifies the signature (`401` and a normal end if it fails), claims the event, emails the recipient, completes it, answers |
| `overdue-reminders`     | Daily at 08:00, Europe/London | Pages through overdue loans and starts one `overdue-reminder-send` run per loan, without waiting for it                    |
| `overdue-reminder-send` | Called once per overdue loan  | Claims today's reminder for the loan, emails the borrower and completes it                                                 |
| `error-handler`         | Error Trigger                 | Emails the operator the workflow, failed node, execution id and error code only, then records the failure in Convex        |

Each reminder runs as its own execution, so a retry repeats only that loan's
claim or email, and one loan that keeps failing (a rejected address, say) is
reported without resending to, or blocking, the other borrowers. A reminder
whose run stops after its claim is marked `failed` (`lease_expired`) in Convex
when the 15-minute lease ends; re-running `overdue-reminders` the same day
claims it again. The error workflow sends the alert first and
records the failure in Convex whether or not the alert went out, so an SMTP
outage still shows in Convex and a Convex outage still reaches the operator.

The 15-minute lease, not the 30-second webhook timeout, is what stops
duplicate sends: a slow n8n run (retries included) can outlast the timeout, and
Convex's retry then gets `busy` until the run completes or its lease expires.

**Set up n8n locally** (once, after `npm run dev:stack`):

1. Generate the two HMAC secrets, put them in `.env.local` as
   `N8N_WEBHOOK_SECRET` and `CONVEX_WEBHOOK_SECRET`, and restart the stack.
   Put the same values in `.env.convex.local`, with
   `N8N_REQUEST_WEBHOOK_URL=http://n8n:5678/webhook/request-notification`, and
   sync them:

   ```bash
   openssl rand -hex 32   # N8N_WEBHOOK_SECRET
   openssl rand -hex 32   # CONVEX_WEBHOOK_SECRET
   npm run dev:stack
   npm run env:convex
   ```

2. In n8n (<http://127.0.0.1:5678>), create an **SMTP** credential named
   `LendLoop SMTP`: host `mailpit`, port `1025`, no user, password or SSL.
3. Import the workflows. They keep their ids, so the business workflows stay
   linked to `error-handler` (id `lendloopErrorWf1`) and `overdue-reminders`
   stays linked to `overdue-reminder-send` (id `lendloopRemindOne`):

   ```bash
   docker compose --env-file .env.local cp n8n/workflows n8n:/tmp/workflows
   docker compose --env-file .env.local exec n8n n8n import:workflow --separate --input=/tmp/workflows
   ```

4. Open each email node and pick the `LendLoop SMTP` credential (imports refer
   to it by id, which differs per instance). If you imported under other ids,
   set **Settings → Error workflow** to `error-handler` in the three business
   workflows, point **Send each reminder** at `overdue-reminder-send`, and set that
   workflow's allowed caller to the `overdue-reminders` id.
5. Publish (activate) all four workflows. n8n 2.x runs an error workflow or a
   sub-workflow only when it is published, so an unpublished `error-handler`
   means failed runs are not reported:

   ```bash
   docker compose --env-file .env.local exec n8n n8n publish:workflow --id=lendloopNotifyWf
   docker compose --env-file .env.local exec n8n n8n publish:workflow --id=lendloopRemindWf
   docker compose --env-file .env.local exec n8n n8n publish:workflow --id=lendloopRemindOne
   docker compose --env-file .env.local exec n8n n8n publish:workflow --id=lendloopErrorWf1
   ```

To export after editing, run
`n8n export:workflow --all --separate --output=/tmp/workflows` in the
container, copy the files back, and check the diff: `npm run guard:n8n`
rejects secrets, inline credentials, `pinData`, missing retries and swallowed
errors.

**How n8n gets the HMAC secrets.** Code nodes cannot read n8n credentials,
external secrets need an n8n Enterprise licence, and Variables are readable by
every workflow editor anyway. So the two HMAC secrets are passed to n8n as
environment variables and read with `$env` (`N8N_BLOCK_ENV_ACCESS_IN_NODE=false`).
They are the only secrets in n8n's environment: the encryption key is mounted
as a file and the SMTP password lives in an n8n credential. The residual risk
is that anyone who can edit workflows can read those two secrets, so keep n8n
editor access to operators.

**Rejected webhook calls.** A forged, stale or unreadable call to the
notification webhook gets a `401` and ends normally, so it never reaches the
error workflow; n8n logs only the reason code (`webhook_rejected`, through
`CODE_ENABLE_STDOUT=true`). n8n refuses
bodies over 1 MiB (`N8N_PAYLOAD_SIZE_MAX`). In production, put a rate limit in
front of `/webhook/request-notification` at the reverse proxy.

**Data minimisation in n8n.** Emails are plain text, so user-entered names
cannot become markup (a mail client may still turn a URL-like name into a link). The error workflow never forwards error
messages. n8n keeps no execution data for successful runs; failed runs, which
can include a recipient's email, are kept for 7 days for debugging
(`EXECUTIONS_DATA_MAX_AGE=168`).

## Production readiness

What is already production-grade: authorization in every Convex function,
HMAC signing with a timestamp window in both directions, an idempotent outbox
with retries and leases, rate limits on tool and request creation and on the
n8n endpoints, an error workflow that alerts the operator and records the
failure in Convex, and admin roles that can only be set from the CLI. To run
LendLoop for real neighbourhoods, I would add the following.

**Infrastructure**

- Separate dev, staging and prod Convex deployments and Clerk instances, with
  deploys from CI only.
- Secrets in a managed vault with scheduled rotation. Rotating an HMAC secret
  would accept the old and new values for a short overlap.
- n8n on a managed or highly available deployment: queue mode with Redis
  workers, Postgres instead of SQLite, HTTPS and SSO for the editor, and a rate
  limit on the public webhook at the reverse proxy.
- A per-message nonce on signed calls. Today a replay inside the five-minute
  window is harmless because claims and completions are idempotent, but a nonce
  store would reject it outright.

**Reliability and observability**

- Rate limits on the remaining mutations (edit, approve, decline, return).
- Structured logs shipped to a log store, Sentry for the app and Convex, and
  paging on the error workflow rather than email alone.
- A way for admins to requeue `failed` notifications once the cause is fixed;
  today they are recorded and visible but not redriven.
- Per-user time zones. Dates and the overdue cutoff use Europe/London, which
  fits one neighbourhood but not several.

**Admin access and compliance**

- Keep admin provisioning out of band, as it is now (`admin:setRole` is an
  internal mutation). Let existing admins grant admin in the app only with MFA,
  a second admin's approval and short sessions, and later split the role into
  narrower ones such as moderator and support.
- An append-only audit log for role changes, listing removals and Trusted
  Lender marks. Today these are structured log lines plus `removedBy` and
  `markedBy` fields on the rows.
- Account deletion and data export (GDPR and NDPR), driven by Clerk's
  user-deleted webhook, and a retention policy for loan history and the
  automation outbox.

**Features**

- Tool photos in Convex file storage, with type and size checks and EXIF and
  GPS metadata stripped, so a photo never leaks the lender's location.
- Structured specs per category, such as voltage or blade size.
- Pickup or delivery scheduling, where the lender's address is shared only
  with the approved borrower and only for the loan's dates.
- Handover verification: the borrower shows a one-time code or QR at pickup
  and the lender confirms it in the app, which proves the right person
  collected the tool. The same check, in reverse, confirms the return.

## Working in this repository

- [Implementation plan](docs/implementation-plan.md) — architecture, data
  model, integration contracts and the ordered task list.
- [CONTRIBUTING.md](CONTRIBUTING.md) — setup, quality gates and conventions.
- [AGENTS.md](AGENTS.md) — rules for coding agents, including the definition of
  done enforced by the quality agent.
