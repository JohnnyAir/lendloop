# LendLoop — agent instructions

LendLoop is a neighbourhood tool-lending board: neighbours list tools, request to
borrow them for a date range, and get notifications and overdue reminders through
n8n. Stack: Next.js (App Router), Clerk, Convex, n8n, TypeScript.

`CLAUDE.md` is a symlink to this file so every agent reads the same rules. Gates
and conventions are in [CONTRIBUTING.md](CONTRIBUTING.md); product requirements are
in [requirements](.agents/skills/lendloop-engineering/references/requirements.md).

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
- **Do not edit** anything outside this repository, including reference projects
  you were shown for context.

## Definition of done

A task is **not done** — do not mark it complete, report it as finished, or open
a PR as ready — until the [`quality-agent`](.agents/skills/quality-agent/SKILL.md)
skill returns `VERDICT: pass` for the exact tree. That skill is the single source
for what "done" means (gates, reviewers, deferrals, re-runs).

## Project skills

Skills live in [`.agents/skills/`](.agents/skills/) (canonical);
`.claude/skills` is a symlink to it. See [`.agents/README.md`](.agents/README.md).

- `lendloop-engineering` — load before writing or changing code. Architecture,
  Convex/Clerk/n8n patterns, functional style, testing rules.
- `quality-agent` — load before marking any task done or opening a PR.
- `create-pr` — assemble and open a PR with this repository's template.

The read-only reviewer subagents in [`.claude/agents/`](.claude/agents/) are
launched by the `quality-agent` skill, not directly.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
