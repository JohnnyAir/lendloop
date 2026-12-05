# TypeScript and functional style

Write code that is short, pure where possible, and hard to misuse. ESLint
(`eslint.config.mjs`) enforces much of this (no `let`, loops, classes, `this`,
mutation, enums, IIFEs, default exports, floating promises, non-exhaustive
switches). The rest — `readonly` types, `||` versus `??` on non-nullable values,
naming, structure — is reviewer judgment. Where the linter and this guide
disagree, the linter wins and the guide is fixed.

## Principles

- **DOT** do one thing · **YAGNI** · **KISS** · **DRY** for business rules
  (not for look-alike markup) · **SDA** self-describing APIs.
- Simplicity is removing the obvious and adding the meaningful: hide the obvious
  inside the abstraction; pass the meaningful in as parameters with defaults.
- Functional core, imperative shell: domain logic is pure functions over plain
  data; I/O (Convex `ctx`, `fetch`, Clerk, n8n) stays at the edges and is thin.

## Constraints

- Favour pure, composable functions. One job per function; separate mapping
  from I/O.
- Immutability: `const` only, spread/rest instead of mutation, `readonly` on
  shared types and arrays. No `let`, no `push`/`splice`/`sort` on shared data
  (use `toSorted`, `toSpliced`, `with`).
- `map`/`filter`/`reduce`/`flatMap` over loops. No `for`, `while`, `for…in`.
- No `class`, `extends` or `this`. Compose functions and data.
- Named exports only. The exception is files a framework loads by convention
  (Next.js `page`/`layout`/`route` files, `*.config.*`), which ESLint allows.
- Model states with discriminated unions and exhaustive `switch` (the
  `switch-exhaustiveness-check` rule enforces it). No enums: use string literal
  unions or `as const` objects.
- Options objects with defaults in the signature, not positional nulls:
  `const listTools = ({ category = 'all', limit = 50 } = {}) => …`
- Destructure instead of verbose property assignment
  (`const { status } = request`).
- Avoid `||` for defaults (it eats `0` and `''`); use parameter defaults or `??`.
- `async`/`await` over raw promise chains. Every promise is awaited or
  returned (`no-floating-promises`).
- Strict equality only. No `any`; use `unknown` and narrow, or a validator.
- No IIFEs. Group by feature, not by technical type.
- Parse, don't validate: turn untrusted input into a typed value once at the
  boundary (Convex `v` validators, a schema for webhook bodies), then trust the
  type inside.
- Errors: throw `ConvexError` with a stable code for expected failures in Convex
  functions; never return `null` to mean "failed". Do not swallow errors in a
  `catch` without handling or reporting them.

## Naming

- Functions are verbs (`approveRequest`, `signPayload`). Predicates read as
  questions (`isOverdue`, `canApprove`, `hasRole`).
- Standalone verbs over `noun.method`: `createLoan()` not `Loan.create()`.
- Constants in `SCREAMING_SNAKE_CASE`. Types and components in `PascalCase`.
- Higher-order wrappers are `with<Thing>` (`withAuthUser`).
- Positive form: `isAvailable`, not `isNotUnavailable`.

## React (Next.js App Router)

- Server Components by default; add `'use client'` only for interactivity.
- Display components are pure functions of props. Data and state live in a thin
  container (or a hook) that renders one display component.
- Use proper React types (`ComponentProps<'button'>`, `ReactNode`,
  `MouseEventHandler<HTMLButtonElement>`); never `(e: any) => void`.
- Derive state instead of syncing it in effects. Effects are for external
  systems only.
- Accessible by default: semantic elements, labels on inputs, keyboard focus,
  visible states for loading, empty and error.

## Comments

- Minimal docblocks on exported APIs: what it does or returns, one line.
- Inline `//` only for a non-obvious _why_. Never restate the code or the style
  guide. Comments must stand alone without knowledge of the task or plan.
