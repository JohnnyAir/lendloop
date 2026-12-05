# LendLoop — agent instructions

LendLoop is a neighbourhood tool-lending board: neighbours list tools, request to
borrow them for a date range, and get notifications and overdue reminders through
n8n. Stack: Next.js (App Router), Clerk, Convex, n8n, TypeScript.

`CLAUDE.md` is a symlink to this file so every agent reads the same rules. Human
workflow, gates and conventions live in [CONTRIBUTING.md](CONTRIBUTING.md) and are
not repeated here. The product requirements are in
[requirements](.agents/skills/lendloop-engineering/references/requirements.md).

## Non-negotiables

- **Production quality.** This is shipped software, not a demo. No TODO stubs,
  mocked security, or "good enough for the interview" shortcuts.
- **Security first.** Authorization is enforced in Convex functions, never only in
  the UI. Deny by default. Secrets live in environment variables or n8n
  credentials, never in code, logs or exported workflow JSON.
- **Data minimisation.** Each boundary (public page, n8n payload, log line) gets
  only the fields it needs. The public tool list never exposes owner details.
- **Functional style.** Pure functions, immutable data, composition over classes.
  See the [TypeScript guide](.agents/skills/lendloop-engineering/references/typescript-fp.md).
- **Truthful state.** Model domain states explicitly (unions, not boolean soup).
  Unknown is not zero, missing is not success, and a failure is never silent.
- **Smallest correct change.** Trace the real flow, fix the root cause, reuse what
  exists. Do not build for hypothetical requirements.
- **Never weaken a gate** (lint rule, test, guard, audit level) to make a change
  pass. Fix the code or the test.
- **Do not edit** anything outside this repository, including reference projects
  you were shown for context.

## Definition of done

A task is **not done** — do not mark it complete, report it as finished, or open a
PR as ready — until the **quality agent** passes on the exact tree:

1. `npm run quality:agent` is green (deterministic gates).
2. The [`quality-agent`](.agents/skills/quality-agent/SKILL.md) skill has run the
   security, code-style and correctness reviewers and returned `VERDICT: pass`.

A pass on an earlier tree does not carry over: any edit after the review means
re-running both steps (a follow-up review may be scoped to the fix delta). The
pre-commit hook is a fast first check, not a substitute.

## Project skills

Skills live in [`.agents/skills/`](.agents/skills/) (canonical);
`.claude/skills` is a symlink to it. See [`.agents/README.md`](.agents/README.md).

- `lendloop-engineering` — load before writing or changing code. Architecture,
  Convex/Clerk/n8n patterns, functional style, testing rules.
- `quality-agent` — load before marking any task done or opening a PR. Runs the
  gates and the three reviewers, and decides the verdict.
- `create-pr` — assemble and open a PR with this repository's template.

Review subagents live in [`.claude/agents/`](.claude/agents/):
`security-reviewer`, `style-reviewer`, `correctness-reviewer`. They are read-only
and are normally launched by the `quality-agent` skill, not directly.
