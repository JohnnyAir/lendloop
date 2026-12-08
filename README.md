# LendLoop

Borrow what you need. Lend what you don't.

A neighbourhood tool-lending board built with Next.js, Clerk, Convex and n8n.
Neighbours list tools they are willing to lend, ask to borrow each other's
tools for a date range, and get email notifications and overdue reminders sent
by n8n.

- **Public page:** the LendLoop name, tagline, the tools available today (name
  and category only) and a "Sign in to lend or borrow" button.
- **Signed in:** browse every tool with its availability and filter by category;
  list, edit and remove your own tools; request to borrow; approve, decline and
  mark returned on your own tools; "My listings", "My requests" and "Incoming
  requests", each loan showing its latest notification or reminder.
- **Admin:** remove any listing, view all loans, mark or unmark a Trusted
  Lender, and see failed or unconfirmed automation.
- **Automation:** a signed webhook from Convex to n8n for every request change
  and admin notice, a daily overdue-reminder run that writes its result back,
  and an error workflow that alerts the operator and records each failure.

Contents: [Architecture](#architecture) ·
[Local setup](#local-setup) ·
[Development](#development) ·
[Security and data minimisation](#security-and-data-minimisation) ·
[Requirements coverage](#requirements-coverage) ·
[Running in production](#running-in-production)

## Architecture

```mermaid
flowchart LR
  browser[Browser] -->|pages| next[Next.js App Router]
  browser -->|sign-in| clerk[Clerk]
  browser -->|queries and mutations with a Clerk JWT| convex[Convex functions]
  next -->|server-side role check for /app/admin| convex
  clerk -.->|JWT template convex, verified by Convex| convex
  convex -->|outbox row, then a signed POST| n8n[n8n workflows]
  n8n -->|signed POST: claim, complete, overdue loans, failures| http[Convex HTTP actions]
  http --> convex
  n8n -->|SMTP| mail[Email, Mailpit locally]
```

- **Next.js** (App Router) renders the public page and the signed-in app.
  `proxy.ts` sends signed-out visitors on `/app/*` to sign-in and sets a
  per-request nonce Content Security Policy. Pages hold no data rules: the
  browser talks to Convex directly with the user's Clerk token.
- **Clerk** signs users in. Convex verifies the token issued from the
  `convex` JWT template, and `users.ensureCurrent` creates the user's row from
  its verified claims.
- **Convex** holds all data and every rule, through the function builders in
  `convex/lib/functions.ts` (`publicQuery`, `identityMutation`,
  `userQuery`/`userMutation`, `adminQuery`/`adminMutation`). Domain rules
  (the request state machine, dates, availability, payloads) are pure
  functions in `convex/model/`.
- **n8n** sends every email. Convex pushes notifications to a webhook; n8n
  pulls overdue loans on a schedule. n8n never reads the database: it calls
  four signed Convex HTTP endpoints (`convex/http.ts`).
- **Mailpit** catches all email locally.

### How a notification travels

A request change, or an admin action on a lender, writes an `automationEvents`
outbox row in the same transaction, so a notification is never lost or sent
for a change that rolled back. Once it commits, Convex POSTs a signed, minimal
payload to n8n, which **claims** the event, emails the recipient and
**completes** it; the app shows the result on the loan ("Borrower notified of
the approval"). Overdue reminders work the other way round: n8n pulls the
overdue loans daily and claims and completes one reminder per loan. Any failed
run reaches the error workflow. Details:
[Notification delivery](#notification-delivery-and-request-signing),
[Endpoints for n8n](#endpoints-for-n8n), [n8n workflows](#n8n-workflows).

### Key decisions

- **Convex is the only access layer.** The UI only hides what Convex would
  refuse anyway; see [Security](#security-and-data-minimisation).
- **Claim and complete.** n8n confirms each send explicitly, so Convex knows the
  difference between "n8n answered 200" and "the email went out", and an
  unconfirmed send is visible rather than assumed.
- **States are unions, not flags.** A request is `pending`, `approved`,
  `declined` or `cancelled` (both with a reason), or `returned`, and changes
  only through one transition table. A delivery is `queued`, `claimed`,
  `delivered` or `failed` with an error code. Availability and "overdue" are
  derived from dates, never stored.
- **Dates are calendar dates** (`YYYY-MM-DD`) in the neighbourhood's time zone
  (Europe/London), so a loan is overdue the day after its end date wherever the
  server runs. The app works out today's date in that zone and passes it to
  queries as an argument, rather than queries reading the clock, which keeps
  Convex query results cacheable.
- **Soft deletes.** Removing a listing marks it removed with who and why, and
  cancels its pending requests and loans that have not started, so history and
  activity stay intact.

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
| `LENDLOOP_OPERATOR_EMAIL`           | `.env.local` (to n8n) | no          | Where the error workflow sends failure alerts   |
| `LENDLOOP_APP_URL`                  | `.env.local` (to n8n) | no          | Site origin for the sign-in link in user emails |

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

Admin actions on a lender go through the same outbox and webhook:

- An admin removing a listing tells its owner (`listing.removed`, keyed
  `notify:tool:<toolId>:removed`, with the tool name). An owner removing their
  own listing sends nothing to them; borrowers hear through their cancelled
  requests either way.
- An admin marking or unmarking a Trusted Lender tells that user
  (`trusted_lender.marked` / `trusted_lender.unmarked`, keyed
  `notify:user:<userId>:trusted|untrusted:<time>`). Setting the mark it already
  has sends nothing.
- These payloads carry only the event key, type, the recipient's email and
  first name, and the tool name for a removal: no dates and nothing about the
  admin. n8n claims them like request notifications, with
  `{ kind: 'request_notification', eventKey }`.

Delivery rules:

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

**Sign-in links.** Every user email ends with "Sign in to LendLoop:" and a link
to the page it is about: `/app/incoming` for an owner's request news,
`/app/requests` for a borrower's (and overdue reminders), `/app/listings` for
admin notices. A signed-out reader signs in first and lands there. The origin
comes from `LENDLOOP_APP_URL` in n8n's environment (`docker-compose.yml`
defaults it to `http://localhost:3000` for local development). Each workflow
checks it after verifying the request and before it claims a delivery, and refuses
to run unless it is an origin only: `https` with a real host name and a valid
port, or `http` on localhost. A bad value fails the run before anything is
claimed, and the error workflow alerts the operator. Convex retries the
notification with backoff, a bounded number of times, then records it as
failed; a reminder that could not run is not sent that day, and the next daily
run sends the next one.

## Security and data minimisation

### Authentication and roles

- **Sign-in:** Clerk. Convex verifies every token against the Clerk issuer,
  and refuses an account without a verified email.
- **Deny by default:** every public Convex function is built from
  `convex/lib/functions.ts`, which authenticates before the handler runs.
  ESLint forbids the raw builders anywhere else, and
  `convex/authorization.test.ts` calls every registered public function
  signed out and expects `UNAUTHENTICATED`; only `tools.listPublic` is public
  by design.
- **Roles** (`user`, `admin`) live on the user row. New users are always
  `user`; only an operator can promote someone (`admin.setRole`, an internal
  mutation run from the CLI). The role is read on every call, so a change
  applies at once. `isAdminRole` in `convex/model/users.ts` is the one place the
  rule is written.
- **Ownership:** owners edit and remove only their own tools and act only on
  requests for them; borrowers act only on their own requests. A caller who is
  not a party gets `NOT_FOUND`, so other users' records cannot be probed; a
  party acting in the other's role (a borrower approving) gets `FORBIDDEN`. No
  public argument can name a role or an owner, which the authorization test
  also checks.
- **Admin pages:** `/app/admin` checks the role on the server and shows the
  404 page to anyone else; a test fails if a page there skips that check. The
  check only hides the page: the data behind it is refused by Convex anyway.
- **Abuse limits:** per user, at most 20 new tools and 10 new requests an hour;
  one pending request per borrower per tool, and 50 pending requests per tool.
- **Browser:** a nonce Content Security Policy, HSTS in production and framing
  denial (see [Security headers](#security-headers)).

### What crosses each boundary

| Boundary                               | Gets                                                                                                                                                                                                                             | Never gets                                                               |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Public page (`tools.listPublic`)       | Name and category of tools available on the date the caller passes (the page sends today), at most 100                                                                                                                           | Owner name, email or id; tool id, condition, description                 |
| Signed-in tool list (`tools.list`)     | Tool fields, availability, the owner's first name and Trusted Lender mark, whether it is yours                                                                                                                                   | Owner email or id                                                        |
| Booked dates (`requests.bookedRanges`) | Date ranges of a tool's current and upcoming approved loans, for the borrow form                                                                                                                                                 | Who booked them                                                          |
| Request lists                          | Tool name and category, dates, note, state, the other party's first name, the latest delivery status                                                                                                                             | The other party's email or id                                            |
| Admin views                            | Users' ids, first names, roles and Trusted Lender marks; loans with first names, dates and phase; failed deliveries with what they were about, error code and attempts; failed n8n runs as execution id, workflow, node and code | Emails, payloads, event keys                                             |
| Convex → n8n notification              | Event key, type, reason, the recipient's email and first name, tool name, dates (request types only)                                                                                                                             | Ids beyond those inside the event key, notes, the other party, the admin |
| n8n ← Convex overdue list              | Request id, the borrower's email and first name, tool name, due date, days overdue                                                                                                                                               | The owner, notes, anything about other loans                             |
| n8n → Convex failure report            | Execution id, workflow and node name, an error code from a fixed list                                                                                                                                                            | Error messages (they can hold emails or response bodies)                 |
| Emails                                 | Plain text: the recipient's first name, the tool, dates, a sign-in link with no ids or tokens                                                                                                                                    | Markup, the other party's contact details                                |
| Logs (Convex and n8n)                  | Event names, ids and reason codes                                                                                                                                                                                                | Emails, payloads, secrets, response bodies                               |

Convex `returns` validators are strict, so a function cannot return a field
its validator does not list.

### Integration security

Both directions are HMAC-signed with separate secrets, the Convex endpoints
check size and signature before decoding a body, every write-back is keyed so
a retry creates no second record, and a failed run always reaches the error
workflow and the admin's Automation tab. Convex refuses a webhook URL that is
not `https` outside local development. Details:
[Notification delivery](#notification-delivery-and-request-signing),
[Endpoints for n8n](#endpoints-for-n8n), [n8n workflows](#n8n-workflows).

### Secrets

- Secrets live only in environment variables and n8n credentials:
  `.env.local` (git-ignored), the Convex deployment's environment, the n8n
  SMTP credential and the n8n encryption key file outside the repository. See
  [Environment variables](#environment-variables).
- Exported workflows hold credential references only. `npm run guard:n8n`
  rejects secrets, inline credentials and `pinData`, and `npm run
guard:secrets` scans the repository; both run in `npm run quality:agent`,
  which CI runs alongside gitleaks.

### Accepted risks

- **Emails are at-least-once.** Records are exactly-once, but if n8n sends an
  email and its completion is lost, a later claim after the 15-minute lease
  can send it again.
- **Signed calls can be replayed within five minutes.** There is no nonce;
  claims and completions are idempotent, so a replay changes nothing.
- **The public list takes the caller's date.** Anyone can ask which tools are
  available on another day, which shows when a named tool is out on loan,
  though never whose it is or who has it.
- **n8n editors can read the HMAC secrets** through `$env` (see
  [How n8n gets the HMAC secrets](#n8n-workflows)). Keep n8n editor access to
  operators.
- **Failed n8n executions are kept for 7 days**, and can include a recipient's
  email. Successful ones are not kept.
- **A mail client may turn a URL-like tool name into a link**, even in plain
  text.
- **The public page is capped.** It checks the 300 newest listings and shows
  at most 100 available tools, with a notice when the list is cut off.

## Requirements coverage

| ID      | Requirement                                        | Implementation                                                                                       | Tests                                                                                            |
| ------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| PUB-1   | Name and tagline                                   | `app/(public)/page.tsx`                                                                              | `app/(public)/page.test.tsx`                                                                     |
| PUB-2   | Available tools, name and category only            | `tools.listPublic` (`convex/tools.ts`), `features/public-tools/`                                     | `convex/tools.test.ts` (`tools.listPublic`), `features/public-tools/*.test.tsx`                  |
| PUB-3   | "Sign in to lend or borrow" wired to Clerk         | `features/public-tools/hero-actions.tsx`                                                             | `features/public-tools/hero-actions.test.tsx`                                                    |
| APP-1   | List a tool                                        | `tools.create`, `features/tools/tool-form-sheet.tsx`                                                 | `convex/tools.test.ts`, `features/tools/tool-form*.test.ts*`                                     |
| APP-2   | Request to borrow for a date range                 | `requests.create`, `features/requests/borrow-dialog.tsx`                                             | `convex/requests.test.ts` (`requests.create`), `features/requests/borrow-dialog.test.tsx`        |
| APP-3   | Approve or decline on own tools                    | `requests.approve`, `requests.decline`                                                               | `convex/requests.test.ts` (`requests.approve`, who may act)                                      |
| APP-4   | Mark a loan returned                               | `requests.markReturned`                                                                              | `convex/requests.test.ts` (transitions, who may act)                                             |
| APP-5   | All tools with availability, filter by category    | `tools.list`, `features/tools/tools-browser.tsx`                                                     | `convex/tools.test.ts` (`tools.list`), `features/tools/tools-browser.test.tsx`                   |
| APP-6   | My listings, My requests, Incoming requests        | `/app/listings`, `/app/requests`, `/app/incoming`                                                    | `features/listings/*.test.tsx`, `features/requests/request-containers.test.tsx`                  |
| APP-7   | Minimal layout                                     | shadcn dashboard shell (`components/app-sidebar.tsx`, `app/(app)/app/layout.tsx`)                    | `components/app-sidebar.test.tsx`                                                                |
| RBAC-1  | Rules enforced in Convex                           | `convex/lib/functions.ts`, `convex/lib/auth.ts`                                                      | `convex/authorization.test.ts`, `convex/admin.test.ts`, `convex/requests.test.ts`                |
| RBAC-2  | Role from a trusted source                         | The `role` field on the user row, `admin.setRole` (internal), `isAdminRole`                          | `convex/authorization.test.ts` (privileged arguments), `convex/users.test.ts`                    |
| RBAC-3  | Act only on own tools or own borrowing             | `requireToolOwner`, `requireRequestParty`                                                            | `convex/requests.test.ts` (who may act), `convex/tools.test.ts`                                  |
| Admin   | Remove any listing, view all loans, Trusted Lender | `admin.removeTool`, `admin.listLoans`, `admin.setTrustedLender`, `features/admin/`                   | `convex/admin.test.ts`, `features/admin/*.test.tsx`                                              |
| AUT-1   | Request notification workflow                      | `convex/lib/requests.ts` (outbox), `convex/automation.ts`, `n8n/workflows/request-notification.json` | `convex/automation.test.ts`, `n8n/workflows.test.ts`                                             |
| AUT-2   | Daily overdue reminders with write-back            | `overdue-reminders.json`, `overdue-reminder-send.json`, `/n8n/overdue-loans`, claim and complete     | `convex/http.test.ts` (overdue reminders), `n8n/workflows.test.ts`                               |
| AUT-3   | Signed in both directions                          | `convex/model/signing.ts`, `convex/lib/webhooks.ts`, the n8n signing and verifying nodes             | `convex/model/signing.test.ts` (shared vectors), `convex/http.test.ts`, `n8n/workflows.test.ts`  |
| AUT-4   | Secrets only in env and credentials                | `convex/env.ts`, n8n credentials, `$env`                                                             | `scripts/quality/secrets.test.ts`, `scripts/quality/n8n-workflows.test.ts`, `convex/env.test.ts` |
| AUT-5   | Idempotent write-backs                             | Outbox keys, `convex/n8n.ts` claim and complete                                                      | `convex/http.test.ts` (claim, complete), `convex/automation.test.ts` (`enqueueEvent`)            |
| AUT-6   | Retries and an error workflow                      | `convex/automation.ts` backoff, n8n node retries, `error-handler.json`, `/n8n/workflow-failures`     | `convex/automation.test.ts`, `convex/http.test.ts`, `n8n/workflows.test.ts`                      |
| AUT-7   | Activity on each loan (bonus)                      | `latestActivity`, `requests.activity`, `features/automation/`                                        | `convex/requests.test.ts` (activity), `features/automation/*.test.ts*`                           |
| DEL-1–3 | Source, workflow JSON, README                      | This repository, `n8n/workflows/`, this file                                                         | `npm run guard:n8n` for the workflow JSON; the rest by review                                    |

## Running in production

The local stack is for development only. To run LendLoop for real:

- **Hosting.** Deploy Next.js to Vercel (or similar), use a Convex Cloud
  production deployment, and run n8n on n8n Cloud or self-hosted behind TLS
  with secure cookies, a persistent database and backups. Set Convex variables
  in the dashboard or with `npx convex env set --prod`, never from a local
  file, and never set `LENDLOOP_SEED_ENABLED` there.
- **Clerk.** A production instance with email verification required, its own
  `convex` JWT template, and `CLERK_JWT_ISSUER_DOMAIN` pointing at it.
- **Email.** A real provider (Postmark, SES, Resend) with SPF, DKIM and DMARC
  on a domain you own, bounce handling, and `LENDLOOP_APP_URL` set to the
  public `https` origin.
- **Secrets.** Generate fresh HMAC secrets per environment, keep them in a
  secret manager, and rotate them on a schedule. Rotation today needs both
  sides changed together; accepting two secrets during a rollover would remove
  that window.
- **n8n access.** Put the editor behind a VPN or SSO, and a rate limit and
  size limit in front of the webhook at the reverse proxy. External secrets
  would hide the HMAC secrets from editors, but Code nodes cannot read them,
  so signing would have to move out of Code nodes first.
- **Monitoring.** Alert on the error workflow's failures and on deliveries
  that stay `failed` or unconfirmed, export Convex and n8n logs to a log
  service, and add uptime checks for the webhook and the Convex endpoints.
- **Data.** Set retention for `automationEvents` and `workflowFailures`, keep
  n8n's short execution retention, and have a data-deletion path for a user
  who leaves (today rows are kept and only listings are soft-deleted).
- **Testing.** Add an end-to-end smoke suite (Playwright) against a staging
  stack to CI, alongside `npm run quality:agent`.
- **Scale.** A larger neighbourhood would need pagination on the public page
  and an index-backed availability filter.

## Working in this repository

- [Implementation plan](docs/implementation-plan.md) — architecture, data
  model, integration contracts and the ordered task list.
- [CONTRIBUTING.md](CONTRIBUTING.md) — setup, quality gates and conventions.
- [AGENTS.md](AGENTS.md) — rules for coding agents, including the definition of
  done enforced by the quality agent.
