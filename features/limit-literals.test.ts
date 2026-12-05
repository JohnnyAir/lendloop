import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { PAGE_SIZE_MAX } from '@/convex/lib/paging';
import { PENDING_PER_TOOL_MAX } from '@/convex/lib/requests';
import { BOOKING_HORIZON_DAYS, LOAN_MAX_DAYS } from '@/convex/model/time';
import { REQUEST_NOTE_MAX, TOOL_DESCRIPTION_MAX, TOOL_NAME_MAX } from '@/convex/model/validators';

/** Server limits the UI must import rather than repeat, so the two cannot drift apart. */
const LIMITS = new Set([
  TOOL_NAME_MAX,
  TOOL_DESCRIPTION_MAX,
  REQUEST_NOTE_MAX,
  LOAN_MAX_DAYS,
  BOOKING_HORIZON_DAYS,
  PAGE_SIZE_MAX,
  PENDING_PER_TOOL_MAX,
]);

const sourceFiles = (dir: string): readonly string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/u.test(entry.name) && !/\.test\.tsx?$/u.test(entry.name) ? [path] : [];
  });

/** Numeric literals outside strings, so Tailwind classes such as `h-10` are ignored. */
const findLimitLiterals = (source: string): readonly number[] =>
  [...source.replace(/(['"`])(?:\\.|(?!\1).)*\1/gsu, '""').matchAll(/\b\d+\b/gu)]
    .map(([match]) => Number(match))
    .filter((value) => LIMITS.has(value));

describe('server limits in the UI', () => {
  test('given every source file under features/, should find no limit written as a number', () => {
    const actual = sourceFiles('features').flatMap((path) =>
      findLimitLiterals(readFileSync(path, 'utf8')).map((value) => `${path}: ${String(value)}`),
    );
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });

  test.each([
    ['a limit written as a number', `const max = ${String(TOOL_NAME_MAX)};`, [TOOL_NAME_MAX]],
    ['a limit inside a class name', `<div className="h-${String(PAGE_SIZE_MAX)}" />`, []],
    ['an imported limit', 'const max = TOOL_NAME_MAX;', []],
  ])('given %s, should report %j', (_label, source, expected) => {
    const actual = findLimitLiterals(source);

    expect(actual).toEqual(expected);
  });
});
