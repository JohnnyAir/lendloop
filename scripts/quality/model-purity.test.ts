import { ESLint } from 'eslint';
import { describe, expect, test } from 'vitest';

const lintModelSource = async (source: string) => {
  const eslint = new ESLint();
  const [result] = await eslint.lintText(source, { filePath: 'convex/model/text.ts' });
  return (result?.messages ?? []).map(({ ruleId }) => ruleId);
};

describe('convex/model purity lint', () => {
  test.each([
    ['Date.now()', 'export const now = Date.now();\n', ['no-restricted-syntax']],
    [
      'new Date() without an argument',
      'export const now = new Date();\n',
      ['no-restricted-syntax'],
    ],
    [
      'Convex server code',
      "import { makeFunctionReference } from 'convex/server';\nexport const ref = makeFunctionReference;\n",
      ['no-restricted-imports'],
    ],
    [
      'generated server code',
      "import { query } from '../_generated/server';\nexport const builder = query;\n",
      ['no-restricted-imports'],
    ],
    ['new Date with a timestamp', 'export const epoch = new Date(0);\n', []],
  ])(
    'given %s, should report %j',
    async (_label, source, expected) => {
      const actual = await lintModelSource(source);

      expect(actual).toEqual(expected);
    },
    30_000,
  );
});
