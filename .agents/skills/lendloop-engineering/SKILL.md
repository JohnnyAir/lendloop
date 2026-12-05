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

## Architecture (target layout)

```text
app/                 Next.js App Router routes (thin: compose features)
  (public)/          signed-out landing page and public tool list
  (app)/             signed-in views: tools, my listings, my/incoming requests, admin
components/          shared presentational components
features/<name>/     feature UI, hooks and pure helpers, colocated tests
convex/
  schema.ts          tables, indexes, validators
  model/             pure domain logic and authz helpers (unit-tested)
  *.ts               thin public/internal functions
  http.ts            signed HTTP endpoints for n8n
n8n/workflows/       exported workflow JSON (no secrets, no pinData)
scripts/quality/     the quality:agent gate runner and guards
```

Adjust when the real scaffold lands, and update this table in the same change.
The scaffold must also extend the tooling: `tsconfig.json` needs `.tsx`, `jsx`
and the DOM lib (split app and scripts configs if needed), and ESLint needs the
Next.js and React hooks plugins. Never loosen an existing rule while doing so.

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
