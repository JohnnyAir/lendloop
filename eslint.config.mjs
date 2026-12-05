// @ts-check
import js from '@eslint/js';
import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import functional from 'eslint-plugin-functional';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const RESTRICTED_SYNTAX = [
  {
    selector: 'TSEnumDeclaration',
    message: 'Use a string literal union or an `as const` object instead of an enum.',
  },
  {
    selector: 'CallExpression[callee.type=/FunctionExpression$/]',
    message: 'Avoid IIFEs. Use a named function or module scope.',
  },
];

// eslint-config-next registers jsx-a11y but enables only a few of its rules. Turning on the
// full recommended set through the same plugin instance avoids registering it twice.
const jsxA11yPlugin = nextCoreWebVitals.find(({ plugins }) => plugins?.['jsx-a11y'])?.plugins?.[
  'jsx-a11y'
];
if (jsxA11yPlugin === undefined) throw new Error('eslint-config-next no longer provides jsx-a11y');
const JSX_A11Y_RECOMMENDED = jsxA11yPlugin.configs.recommended.rules;

const NO_DEFAULT_EXPORT = {
  selector: 'ExportDefaultDeclaration',
  message: 'Use named exports. Default exports are only for files a framework loads by convention.',
};

/**
 * Lint rules are the mechanical half of the style constitution
 * (.agents/skills/lendloop-engineering/references/typescript-fp.md).
 * Never relax a rule to get a change through: fix the code instead.
 */
export default tseslint.config(
  {
    ignores: [
      'node_modules/',
      '.next/',
      'out/',
      'dist/',
      'coverage/',
      '.claude/worktrees/',
      'convex/_generated/',
      'n8n/',
      'next-env.d.ts',
    ],
  },
  js.configs.recommended,
  ...nextCoreWebVitals,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      globals: { ...globals.node },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { functional },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      // Correctness
      eqeqeq: ['error', 'always'],
      'no-implicit-coercion': 'error',
      '@typescript-eslint/no-floating-promises': ['error', { ignoreVoid: false }],
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': [
        'error',
        { considerDefaultExhaustiveForUnions: false, requireDefaultForNonUnion: true },
      ],
      '@typescript-eslint/prefer-nullish-coalescing': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-explicit-any': 'error',

      // Security
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',

      // Functional style
      'functional/no-let': 'error',
      'functional/no-loop-statements': 'error',
      'functional/no-classes': 'error',
      'functional/no-this-expressions': 'error',
      'functional/immutable-data': [
        'error',
        { ignoreImmediateMutation: true, ignoreAccessorPattern: ['process.exitCode'] },
      ],
      'no-param-reassign': ['error', { props: true }],
      'prefer-const': 'error',
      'prefer-arrow-callback': 'error',
      'func-style': ['error', 'expression'],
      'no-restricted-syntax': ['error', ...RESTRICTED_SYNTAX, NO_DEFAULT_EXPORT],
    },
  },
  {
    files: ['**/*.tsx'],
    languageOptions: { globals: { ...globals.browser } },
    rules: { ...JSX_A11Y_RECOMMENDED },
  },
  {
    // Files that a framework or tool imports by convention must default-export.
    files: [
      '*.config.{js,mjs,cjs,ts,mts}',
      'app/**/{page,layout,loading,error,not-found,template,default,route,global-error}.{ts,tsx}',
      'proxy.ts',
      'convex/{schema,auth.config,crons,http}.ts',
    ],
    rules: { 'no-restricted-syntax': ['error', ...RESTRICTED_SYNTAX] },
  },
  {
    // Public Convex functions are built only from the authenticating builders in
    // convex/lib/functions.ts, so a new function cannot skip authentication by accident.
    files: ['convex/**/*.ts'],
    ignores: ['convex/lib/functions.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/_generated/server'],
              importNames: ['query', 'mutation', 'action', 'httpAction'],
              message: 'Use a builder from convex/lib/functions.ts.',
            },
          ],
          paths: [
            {
              name: 'convex/server',
              importNames: [
                'queryGeneric',
                'mutationGeneric',
                'actionGeneric',
                'httpActionGeneric',
              ],
              message: 'Use a builder from convex/lib/functions.ts.',
            },
          ],
        },
      ],
    },
  },
  {
    // Reads use an index range, never a post-filter, so query cost stays bounded and visible.
    files: ['convex/**/*.ts'],
    ignores: ['convex/{schema,auth.config,crons,http}.ts', 'convex/model/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...RESTRICTED_SYNTAX,
        NO_DEFAULT_EXPORT,
        {
          selector:
            "CallExpression[callee.property.name='filter'] CallExpression[callee.property.name='field']",
          message: 'Use withIndex for this condition instead of a database filter.',
        },
      ],
    },
  },
  {
    // The domain model is pure: no Convex server code and no clock. Callers pass the time in.
    files: ['convex/model/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...RESTRICTED_SYNTAX,
        NO_DEFAULT_EXPORT,
        ...[
          "MemberExpression[object.name='Date'][property.name='now']",
          "MemberExpression[object.name='Date'][property.value='now']",
          "MemberExpression[object.name='performance'][property.name='now']",
          "MemberExpression[object.name='globalThis'][property.name='Date']",
          "MemberExpression[object.name='globalThis'][property.value='Date']",
          "VariableDeclarator[init.name='Date'] > ObjectPattern",
          "NewExpression[callee.name='Date'][arguments.length=0]",
        ].map((selector) => ({
          selector,
          message: 'convex/model is pure: take the time as an argument.',
        })),
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'convex/server', message: 'convex/model is pure: no Convex server code.' },
          ],
          patterns: [
            {
              // Model files import only each other: parent paths and the `@/` alias reach
              // generated code, the ctx-bound helpers in convex/lib and the function modules.
              group: ['../**', '@/**', '**/_generated/**', 'convex/server/*'],
              message: 'convex/model is pure: no Convex server code.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    extends: [tseslint.configs.disableTypeChecked],
  },
);
