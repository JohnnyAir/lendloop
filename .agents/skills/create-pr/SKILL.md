---
name: create-pr
description: >-
  Assemble a LendLoop pull request description from the repository template
  (.github/pull_request_template.md) and open the PR. Use whenever asked to
  create, open or describe a PR for the current branch. Requires a passing
  quality-agent verdict on the exact head before the PR is marked ready.
---

# Create PR

Every PR body follows `.github/pull_request_template.md`: same headings, same
order. Reviewers and the quality record depend on fields being where they
expect them.

## Workflow

1. **Gather the real diff.** Find the base (usually `main`):
   `git log --oneline <base>..HEAD`, `git diff <base>...HEAD --stat`, then read
   the full diff for anything non-trivial. Never describe the change from memory
   of the conversation.
2. **Quality gate.** Run the [`quality-agent`](../quality-agent/SKILL.md) skill
   on the exact head you will push, unless it already passed on that exact tree
   in this session. Paste its summary block into "Quality gate".
   - `VERDICT: pass` → the PR may be opened ready for review.
   - Anything else → open it as a **draft** at most, with the open findings
     listed, or stop and fix first.
3. **Summary.** Two to five sentences, or a short list, on what changed and
   why, with the requirement IDs from
   [requirements](../lendloop-engineering/references/requirements.md).
4. **Risk.** Propose a level from what the diff touches, with a one-line reason:
   - Low: copy, styling, docs, tooling with no runtime effect.
   - Medium: business logic, Convex functions, UI flows, workflow JSON.
   - High: auth, roles, RBAC checks, webhook signing, secrets handling, schema
     migrations, data exposure at a boundary.
5. **Security and data.** List authorization rules added or changed, which
   fields cross each boundary, and new environment variables (names only,
   never values). Write "None" when it truly is none.
6. **Deferred majors.** Only those a human explicitly agreed to defer, each
   with its ID and the follow-up. An agent never defers a major on its own.
7. **Media.** For UI changes, attach screenshots if asked or when a preview is
   available. Never describe a screenshot you did not take.
8. **Open the PR.** Push the branch and create the PR. Use a short imperative
   title. Opening a PR is shared-state: do it when the user asked for a PR.
