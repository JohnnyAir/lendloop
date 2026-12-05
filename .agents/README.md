# `.agents/` — shared agent skills

Canonical home of this repository's agent skills. Claude Code reads them
through a symlink, so there is exactly one copy.

```text
.agents/skills/<skill-name>/SKILL.md   # edit here
.claude/skills  →  ../.agents/skills   # Claude Code discovery (symlink)
.claude/agents/<name>.md               # Claude Code subagents (reviewers)
```

## Rules

- Add and edit skills under `.agents/skills/` only. `.claude/skills` is a
  relative symlink; never create a second copy.
- A skill is a directory with a `SKILL.md` (YAML frontmatter `name` and
  `description`, then instructions). Supporting files go in `references/` or
  `assets/` beside it.
- Lowercase, hyphenated directory names matching the skill `name`.
- Reviewer subagents are Claude Code specific and live in `.claude/agents/`.
  They are read-only by construction (`disallowedTools: Edit, Write, …`).

## Skills and agents

| Name                   | Kind     | Use                                                         |
| ---------------------- | -------- | ----------------------------------------------------------- |
| `lendloop-engineering` | skill    | Constitution and references; load before writing code       |
| `quality-agent`        | skill    | Definition-of-done check: gates + three reviewers + verdict |
| `create-pr`            | skill    | PR body from the template, gated on the quality verdict     |
| `security-reviewer`    | subagent | Authz/RBAC, webhooks, secrets, data minimisation, OWASP     |
| `style-reviewer`       | subagent | Functional style, naming, structure, simplicity             |
| `correctness-reviewer` | subagent | Requirements, domain rules, automation, tests               |

## How the quality flow fits together

```text
task work ──► npm run quality:agent ──► quality-agent skill
              (deterministic gates)       ├─ security-reviewer   ┐ in parallel,
                                          ├─ style-reviewer      │ read-only
                                          └─ correctness-reviewer┘
                                       coordinator verifies + triages
                                       VERDICT: pass ──► task done / PR ready
                                       otherwise ──► fix and re-run (see the skill)
```

Run it locally by asking the agent, for example:

```text
Use /quality-agent on this branch against origin/main, including local changes.
```

## Provenance

The review structure (focused passes, stable blocker/major/nit IDs, the
"plausible wrong answer" test audit, the summary block, and the gate runner
schedule) is adapted from an internal frontend review flow. The OWASP 2025
checklist and the functional TypeScript guide are carried over with edits; the
Convex, Clerk and n8n material is written for LendLoop, drawing on the
[Convex best practices](https://docs.convex.dev/understanding/best-practices/).
