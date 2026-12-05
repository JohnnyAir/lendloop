import { ESLint } from 'eslint';
import { describe, expect, test } from 'vitest';

const lintConvexSource = async (source: string) => {
  const eslint = new ESLint();
  const [result] = await eslint.lintText(source, { filePath: 'convex/tools.ts' });
  return (result?.messages ?? [])
    .map(({ ruleId }) => ruleId)
    .filter((ruleId) => ruleId === 'no-restricted-syntax');
};

describe('convex database filter lint', () => {
  test.each([
    [
      'a database filter on a field',
      "export const f = (query: { filter: (fn: (q: { field: (name: string) => unknown }) => unknown) => unknown }) => query.filter((q) => q.field('category'));\n",
      ['no-restricted-syntax'],
    ],
    [
      'an array filter',
      'export const f = (values: readonly number[]) => values.filter((value) => value > 1);\n',
      [],
    ],
  ])(
    'given %s, should report %j',
    async (_label, source, expected) => {
      const actual = await lintConvexSource(source);

      expect(actual).toEqual(expected);
    },
    30_000,
  );
});
