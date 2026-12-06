---
name: lendloop-engineering
description: >-
  LendLoop engineering constitution. Load before writing, changing or refactoring
  code in this repository (Next.js app, Convex functions, n8n workflows, scripts).
  Covers architecture, Convex/Clerk security patterns, the n8n signing contract,
  functional TypeScript style and testing rules. Skip for a question that needs
  no code change.
---

# LendLoop engineering

Produce code that is easy to understand, hard to misuse, secure by default, and
protected by deterministic checks.

## Before editing

1. Find the requirement IDs the task covers in
   [requirements](references/requirements.md).
2. Trace the real flow: UI → Convex function → schema → n8n, as relevant.
3. Search for existing helpers, validators, auth wrappers and tests before
   adding anything.
4. Make the smallest change that fixes the root cause. Prefer, in order: no new
   code, existing code, the platform, an installed dependency, a small local
   function, and only then a new abstraction or dependency.

## Read the reference for the area you touch

| Touching                                              | Read                                                                           |
| ----------------------------------------------------- | ------------------------------------------------------------------------------ |
| Any TypeScript or React                               | [TypeScript and functional style](references/typescript-fp.md)                 |
| `convex/` (schema, queries, mutations, actions, HTTP) | [Convex and Clerk](references/convex.md)                                       |
| Webhooks, HTTP actions, `n8n/` workflows              | [n8n integration](references/n8n-integration.md)                               |
| Auth, roles, secrets, payloads, anything user-facing  | [Security model](references/security.md) and [OWASP](references/owasp-2025.md) |
| Tests                                                 | [Testing](references/testing.md)                                               |

## Architecture

```text
app/                 Next.js App Router routes (thin: compose features)
  (public)/          signed-out landing page and public tool list (site header and footer)
  (auth)/            Clerk sign-in and sign-up pages (site header and footer)
  (app)/app/         signed-in views behind the account gate, in the shadcn dashboard-01 shell
                     (inset sidebar, app header): tools, listings, requests, incoming, admin;
                     /app itself redirects to /app/tools
  layout.tsx         root layout: Clerk, Convex, theme, CSP nonce
components/ui/       shadcn-generated primitives (owned code, linted like ours)
components/          shared shell pieces: site shell (header, footer), app sidebar, app header,
                     nav user, status message
features/<name>/     feature UI, hooks and pure helpers, colocated tests
lib/                 framework-neutral helpers: `cn`, security headers, public env, error messages
proxy.ts             Clerk middleware: /app/* needs a session; per-request nonce CSP
next.config.ts       static security headers
convex/
  _generated/        Convex codegen output, committed
  env.ts             the only reader of Convex environment variables (fails closed)
  schema.ts          tables, indexes, validators
  model/             pure domain rules (no Convex server imports, no clock)
  lib/               ctx-bound helpers: auth checks, function builders (functions.ts),
                     applyTransition and enqueueEvent (planned)
  *.ts               thin functions: public ones built only from lib/functions.ts, internal
                     ones from the generated internal builders
  automation.ts      outbox delivery: signs and POSTs request notifications to n8n, retries
  http.ts            signed HTTP endpoints for n8n (routes only; checks in lib/webhooks.ts)
  n8n.ts             internal claim, complete, overdue list and failure log behind http.ts
n8n/workflows/       exported workflow JSON (no secrets, no pinData); n8n/workflows.test.ts runs their Code nodes
scripts/quality/     the quality:agent gate runner and guards
scripts/seed/        `npm run seed`: Faker dev data for convex/seed.ts (opt-in per deployment)
scripts/env/         `npm run env:convex`: syncs .env.convex.local to the dev deployment (runs before `npm run dev`)
docker-compose.yml   local stack: self-hosted Convex, dashboard, n8n, Mailpit
```

Keep this table in step with the real layout, and update it in the same change;
drop "(planned)" when a path lands. shadcn components come from the shadcn
`new-york-v4` registry (the CLI, or the `apps/v4/registry` sources in the
shadcn GitHub repository when the registry host is unreachable). Each file is
kept whole, so it can be re-synced, and adapted only as the lint rules require
(arrow-function components, `import type`). Never relax a rule for them.

## Rules that are easy to forget

- Authorization lives in Convex. Hiding a button is not access control.
- Public tool list: available tools only, returning name and category. Nothing
  about the owner, and no ids that lead to the owner.
- Internal functions for anything scheduled, cron'd or called from HTTP actions.
- Verify webhook signatures on the raw body before parsing; reject stale
  timestamps; write-backs keyed by an idempotency key.
- No secrets in code, tests, logs or workflow JSON; no secret in `NEXT_PUBLIC_*`.
- Domain states are unions with one transition function; no boolean flags that
  can contradict each other.
- Every new behaviour ships with tests that would fail on the plausible bug.

## Finishing

A task is done only when the [`quality-agent`](../quality-agent/SKILL.md) skill
returns `VERDICT: pass`.
