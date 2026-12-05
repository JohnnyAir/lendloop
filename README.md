# LendLoop

Borrow what you need. Lend what you don't.

A neighbourhood tool-lending board built with Next.js, Clerk, Convex and n8n.

> The application is being built. Local setup, environment variables,
> architecture and the security and data-minimisation decisions will be
> documented here as each part lands.

## Development

```bash
nvm use        # Node 24 (see .nvmrc)
npm install
npm run dev    # http://localhost:3000
```

`npm run build` builds the production app, and `npm run quality:agent` runs
every quality gate. Full local setup, including Convex, Clerk and n8n, is added
as those parts land.

### Security headers

Every page gets a per-request nonce Content Security Policy from `proxy.ts`.
Scripts run only with that nonce, and connections are allowed only to this
origin, Clerk and Convex. `next.config.ts` adds `nosniff`, a referrer policy,
framing denial, a permissions policy and, in production, HSTS. The
`X-Powered-By` header is off.

## Working in this repository

- [Implementation plan](docs/implementation-plan.md) — architecture, data
  model, integration contracts and the ordered task list.
- [CONTRIBUTING.md](CONTRIBUTING.md) — setup, quality gates and conventions.
- [AGENTS.md](AGENTS.md) — rules for coding agents, including the definition of
  done enforced by the quality agent.
