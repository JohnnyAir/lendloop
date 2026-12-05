# Contributing

Human entry point for working in this repository. Agent rules are in
[AGENTS.md](AGENTS.md) (`CLAUDE.md` is a symlink to it); the engineering
constitution and references are in
[`.agents/skills/lendloop-engineering/`](.agents/skills/lendloop-engineering/SKILL.md).

## Setup

```bash
nvm use            # Node 24 (see .nvmrc); Node >= 22.18 also works
npm install        # also points git at .githooks/ for the pre-commit hook
```

## The quality agent

Nothing is done, and no PR is ready, until the quality agent passes on the exact
tree. It has two halves:

1. **Deterministic gates** — `npm run quality:agent`.
2. **Review** — the `quality-agent` skill runs three read-only reviewer subagents
   (security, code style, correctness) in parallel, verifies their findings, and
   returns a verdict. Ask the agent: `Use /quality-agent on this branch.`

A task is complete only with gates green **and** `VERDICT: pass`. Paste the
summary block into the PR's "Quality gate" section.

### Gates

| Gate      | Command                 | What it catches                                                                                                                       |
| --------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck | `npm run typecheck`     | Type errors (`strict`, `noUncheckedIndexedAccess`)                                                                                    |
| Lint      | `npm run lint`          | Correctness (floating promises, exhaustive switches), security (`eval`), functional style (no `let`, loops, classes, mutation, enums) |
| Format    | `npm run format:check`  | Prettier drift                                                                                                                        |
| Tests     | `npm run test`          | Vitest suites                                                                                                                         |
| Secrets   | `npm run guard:secrets` | Credential-shaped values in any file git would commit                                                                                 |
| n8n       | `npm run guard:n8n`     | Secrets, inline credentials or `pinData` in exported workflows; missing error workflow; HTTP nodes without retry                      |
| Audit     | `npm run audit`         | Known high/critical dependency vulnerabilities (needs network)                                                                        |
| Build     | `npm run build`         | Joins automatically once `next` is a dependency                                                                                       |

`npm run quality:fast` runs the first six for the inner loop. `quality:agent`
runs them in parallel, then `build` once the app exists. When an early wave
fails, later gates are reported as `not-run`: that result is partial.

The pre-commit hook runs Prettier, ESLint and the secret scan on staged files.
It is a fast first check, not a substitute for `quality:agent`. CI
(`.github/workflows/quality.yml`) runs the same gates plus a full-history
Gitleaks scan.

### When a gate fails

Fix the code or the test. Never relax a lint rule, lower the audit level, skip a
test, or add an exclusion to get green. A genuine false positive in the secret
scan gets the comment `pragma: allowlist secret` on that line, and the PR says
why.

## Conventions

- Functional TypeScript: see
  [typescript-fp.md](.agents/skills/lendloop-engineering/references/typescript-fp.md).
- Tests: colocated `*.test.ts`, `given …, should …`; see
  [testing.md](.agents/skills/lendloop-engineering/references/testing.md).
- Security: see
  [security.md](.agents/skills/lendloop-engineering/references/security.md).
  Authorization is enforced in Convex; secrets only in env vars and n8n
  credentials.

## Pull requests

Use `.github/pull_request_template.md` (the `create-pr` skill fills it in).
Every PR carries the quality summary block. Majors may be deferred only with a
human's explicit agreement, recorded in the PR.
