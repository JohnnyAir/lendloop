import { ESLint } from 'eslint';
import { describe, expect, test } from 'vitest';

const PURITY_RULES: ReadonlySet<string> = new Set([
  'no-restricted-syntax',
  'no-restricted-imports',
]);

const lintModelSource = async (source: string) => {
  const eslint = new ESLint();
  const [result] = await eslint.lintText(source, { filePath: 'convex/model/text.ts' });
  // Only the purity rules matter here; a probe may also trip unrelated style rules.
  return (result?.messages ?? [])
    .map(({ ruleId }) => ruleId)
    .filter((ruleId) => ruleId !== null && PURITY_RULES.has(ruleId));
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
    ['Date.now read by bracket', "export const now = Date['now']();\n", ['no-restricted-syntax']],
    ['Date.now taken as a value', 'export const clock = Date.now;\n', ['no-restricted-syntax']],
    ['performance.now()', 'export const now = performance.now();\n', ['no-restricted-syntax']],
    ['globalThis.Date', 'export const now = globalThis.Date.now();\n', ['no-restricted-syntax']],
    [
      'the ctx-bound helpers in convex/lib',
      "import { requireUser } from '../lib/auth';\nexport const check = requireUser;\n",
      ['no-restricted-imports'],
    ],
    [
      'a Convex function module',
      "import { getCurrent } from '../users';\nexport const fn = getCurrent;\n",
      ['no-restricted-imports'],
    ],
    [
      'generated server code through the @/ alias',
      "import { query } from '@/convex/_generated/server';\nexport const builder = query;\n",
      ['no-restricted-imports'],
    ],
    [
      'convex/lib through the @/ alias',
      "import { requireUser } from '@/convex/lib/auth';\nexport const check = requireUser;\n",
      ['no-restricted-imports'],
    ],
    [
      'Date.now destructured',
      'const { now } = Date;\nexport const clock = now;\n',
      ['no-restricted-syntax'],
    ],
    ["globalThis['Date']", "export const D = globalThis['Date'];\n", ['no-restricted-syntax']],
    [
      'a sibling model module',
      "import { parseText } from './text.ts';\nexport const parse = parseText;\n",
      [],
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
