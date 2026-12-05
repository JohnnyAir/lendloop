---
name: quality-agent
description: >-
  LendLoop's definition-of-done check. Runs `npm run quality:agent` (deterministic
  gates), then the security, code-style and correctness reviewer subagents on the
  task's changes, verifies and triages their findings, and returns a verdict.
  Use before marking any task done, before reporting work as finished, before
  opening a PR or marking one ready, and when the user asks for /quality-agent or
  a "quality check". Review only: it does not apply fixes itself.
---

# Quality agent

A task is done only when this skill returns `VERDICT: pass` for the exact tree
being handed over. This skill reviews and reports. The implementing agent fixes
findings, then runs it again.

## 1. Establish scope

1. Record the base and head: `git rev-parse HEAD` and the merge-base with
   `origin/main` (or `QUALITY_BASE_REF` if set). If the base is unavailable, say
   so; never silently review a different range.
2. Inventory every changed file, including local work:
   `git diff --name-status <base>`, `git diff --cached --name-status`,
   `git status --short`, `git ls-files --others --exclude-standard`. Plain
   `git diff` misses untracked files. Do not switch branches or discard edits.
3. Collect acceptance criteria: the user's request, the issue or plan, and the
   matching items in
   [requirements](../lendloop-engineering/references/requirements.md). Do not
   invent requirements; list ambiguities as open questions.

## 2. Run the deterministic gates

Run `npm run quality:agent` on the tree in scope and keep the full summary.

- Red gate: that is a blocker. Fix it before spending reviewer time, unless the
  failure is environmental (for example `audit` without network). Report an
  environmental failure as `not-run` with the reason; it is never a pass.
- Reuse an earlier result only if the command, tree (including local changes)
  and environment are identical. Say where reused evidence came from.
- Never weaken, skip or exclude a gate to get green.

## 3. Run the three reviewers

Launch these subagents **in parallel** (one message, three Agent calls):

| Subagent               | Owns                                                                             |
| ---------------------- | -------------------------------------------------------------------------------- |
| `security-reviewer`    | Authz/RBAC, trust boundaries, webhook signing, secrets, data minimisation, OWASP |
| `style-reviewer`       | Functional style, naming, structure, simplicity, React/Convex conventions        |
| `correctness-reviewer` | Task fitness, domain rules and state machine, async/idempotency, tests           |

Give each the same brief, using [the brief template](references/reviewer-brief.md):
base/head SHAs, the changed-file list, acceptance criteria, gate results, and the
report contract. Reviewers return evidence, never edits.

If the Agent tool is unavailable, run the three passes yourself, one after the
other, following each agent file in `.claude/agents/` as the instructions for
that pass. Do not merge the passes into one skim.

Docs-only or config-only diffs still get all three passes, scoped to what changed
(for example: a workflow JSON is a security and correctness surface).

## 4. Verify and triage

You are the coordinator. Reviewer output is candidate findings, not facts.

1. Check each candidate against the source. Drop what you cannot reproduce from
   code or tests; move plausible-but-unproven items to open questions.
2. Merge duplicates that share a root cause. Where reviewers disagree, decide and
   say why.
3. Assign stable IDs and fingerprints, and keep them across re-reviews:
   `B1` blocker, `M1` major, `N1` nit; fingerprint
   `<path>:<symbol-or-rule>`; area tag `security | style | correctness`.

| Severity | Meaning                                                                                                                                                                                                               |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| blocker  | Demonstrable wrong or unsafe behaviour, missing required behaviour, a broken authorization or data-minimisation rule, a red required gate, or a security-sensitive path with no evidence it works. Name the scenario. |
| major    | Concrete maintainability, test-strength or style-rule problem worth fixing now, without a demonstrated release-blocking consequence.                                                                                  |
| nit      | Optional naming or micro-simplification. Never promoted because someone prefers it.                                                                                                                                   |

Any confirmed security finding that lets a user read or change data they do not
own, act beyond their role, forge or replay a webhook, or leak a secret or PII is
a blocker. Any new `pragma: allowlist secret` marker is at least a major that needs a
human's sign-off. No quotas: an empty finding list is a valid outcome.

## 5. Report

Use [the report format](references/report-format.md). Lead with blockers, end
with the summary block, nothing after it.

## 6. Definition of done

- `VERDICT: pass` requires: gates green on this exact tree, zero blockers, all
  three passes complete over the full scope.
- Majors are fixed in the same task, or explicitly deferred by the user and
  recorded in the PR description. An agent never defers a major on its own.
- `changes-required`: fix the blockers (and majors), re-run
  `npm run quality:agent`, then re-run this skill. A follow-up review may be
  scoped to the fix delta plus affected callers; keep the IDs and mark each
  resolution with evidence.
- After **three** rounds still not passing, stop and hand the open findings to
  the user instead of looping.
- Paste the summary block into the PR's "Quality gate" section.
