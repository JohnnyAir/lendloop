# Reviewer brief template

Send this, filled in, to each reviewer subagent. Every reviewer gets the same
brief so their findings cover the same tree.

```text
Review scope
- Repository: lendloop
- Base: <merge-base SHA> (<base ref>)   Head: <HEAD SHA>
- Local changes included: staged | unstaged | untracked (list which)
- Changed files:
  <status> <path>
  ...

Acceptance criteria
- <criterion from the user's request / plan>
- <matching items from .agents/skills/lendloop-engineering/references/requirements.md>
- Open ambiguities: <list or none>

Gate results (npm run quality:agent on this tree)
- <gate>: pass | fail | not-run (<reason>)

Your job
- Follow your agent instructions for your area only.
- Read every changed file in scope and the callers, schema and tests they touch.
- Do not edit files, install packages, commit, or post anything.
- Return findings in the contract below. If you could not finish, say which
  paths you did not review.
```

## Reviewer report contract

Each reviewer returns:

```text
AREA: security | style | correctness
COVERAGE: full | partial (<unreviewed paths>)

FINDINGS
- severity: blocker | major | nit
  fingerprint: <repo-relative path>:<symbol-or-rule>
  location: <path>:<line>
  scenario: <what goes wrong, for whom, and when>
  evidence: <code or test excerpt / reasoning that proves it>
  fix: <smallest change that resolves it>
  check: <regression test or command that would catch it again>

OPEN QUESTIONS
- <plausible issue that needs a decision or more evidence>

NOT APPLICABLE
- <checklist items that do not apply to this diff, with a one-line reason>
```
