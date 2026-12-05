# Quality agent report format

Write the report in this order. Keep it tight: consolidate repeated
observations instead of three overlapping punch lists.

## Scope

- Base/head SHAs, which local changes were included, full or partial coverage,
  any unreviewed paths.
- Each pass (security, style, correctness): complete, partial, or not applicable
  and why.

## Gates

`npm run quality:agent` result per gate: pass, fail, or not-run with the reason.
Say where reused results came from.

## Findings

Blockers, then majors, then nits. Each one:

```text
B1 [security] convex/requests.ts:approveRequest
  Where: convex/requests.ts:42 (introduced in <commit> | pre-existing on <base>)
  Scenario: any signed-in user can approve a request on a tool they do not own.
  Evidence: handler loads the request by id and patches status without comparing
            tool.ownerId to the caller's user id.
  Fix: load the tool, require tool.ownerId === user._id (via requireToolOwner).
  Check: test "given a non-owner, should reject approval" in convex/requests.test.ts.
```

Separate confirmed findings from open questions and from pre-existing issues
outside the task's scope.

## Requirements and tests

- Requirement results: `pass | gap | unclear | out-of-scope`, with the code or
  test that shows it.
- Test audit, one row per important behaviour:
  `Behaviour | Plausible wrong answer | Test that catches it (or none)`.

## Quick fix prompt

A standalone fenced prompt that names the scope and the confirmed blocker IDs.
List majors as recommended, nits as optional, open questions as questions. If
there is nothing to fix, say so.

## Summary block

Always last, nothing after it:

```text
VERDICT: pass | changes-required | incomplete
BLOCKERS: <count>
MAJORS: <count>
NITS: <count>
GATES: pass | fail | partial (<failed or not-run gates>)
COVERAGE: full | partial (<unreviewed scope>)
OPEN: <unresolved blocker IDs and fingerprints, or none>
NOTE: <decisions owed or missing evidence, or none>
```

- `changes-required`: at least one confirmed blocker remains.
- `incomplete`: no confirmed blockers, but scope, a pass, or a required gate is
  unfinished or not-run.
- `pass`: zero blockers, full scope, all three passes done, gates green. It
  means "no blockers found", not approval to merge.
