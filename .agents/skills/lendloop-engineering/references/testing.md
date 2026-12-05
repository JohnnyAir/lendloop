# Testing

Tests exist to catch the bug someone will plausibly write. For each important
behaviour, name the wrong answer and the test that fails when it happens.

## What to test

- **Pure domain logic** (status transitions, overdue rules, date overlap,
  availability, payload shaping, signing): exhaustive unit tests, including
  boundaries and invalid input.
- **Authorization**: for every protected Convex function, a test that the
  rightful caller succeeds and each wrong caller (signed out, other user,
  non-admin) is rejected. Use `convex-test` for function-level tests.
- **Webhooks**: valid signature accepted; wrong secret, tampered body, stale
  timestamp, missing header rejected; the same idempotency key twice creates one
  record.
- **UI**: observable behaviour (what the user sees and can do), not component
  internals. Loading, empty and error states included.

## How tests read

Every test answers five questions: what is under test (the `describe`), what
it should do (`given …, should …`), the actual output, the expected output, and
therefore how to find the bug.

```ts
describe('canTransition', () => {
  test('given an approved request, should allow marking it returned', () => {
    const actual = canTransition({ from: 'approved', to: 'returned' });
    const expected = true;

    expect(actual).toEqual(expected);
  });
});
```

- Name the test `given: …, should: …`. Capture `actual` and `expected` in
  variables; blank line before `actual`, none between `actual` and `expected`,
  blank line before the assertion.
- Prefer `toEqual` with specific values. Avoid `expect.any(...)` and broad
  snapshots.
- Isolated: no shared mutable state between tests. Build data with small
  factory functions with defaults
  (`const createTool = ({ name = 'Drill', category = 'power-tools' } = {}) => …`).
- Expected values are derived by hand, not by calling the production helper:
  copying the same arithmetic copies the same bug.
- Time-dependent tests fix the clock or use offsets from "now"; never a date
  that silently goes stale.
- No line numbers in test names or comments.
- Colocate tests with the module they cover (`foo.ts` → `foo.test.ts`).

## Not tests

- Coverage proves execution, not correctness. Read the assertions.
- A test that mocks away the behaviour it claims to cover is not evidence.
- Never skip, delete or loosen a test to make a change pass.
