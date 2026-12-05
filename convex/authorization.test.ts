// @vitest-environment edge-runtime
import { describe, expect, test } from 'vitest';
import { makeFunctionReference } from 'convex/server';
import { createTest, modules, outcomeOf } from './test.setup.ts';

/**
 * Public functions that need no signed-in user, each with the reason. Everything else that
 * is public must reject a signed-out caller before it reads anything.
 */
const PUBLIC_BY_DESIGN: ReadonlySet<string> = new Set<string>([]);

/** Valid arguments for each public function, so the auth check is reached. */
const SAMPLE_ARGS: Readonly<Record<string, Record<string, unknown>>> = {
  'users:ensureCurrent': {},
  'users:getCurrent': {},
};

type RegisteredFunction = Readonly<{
  isPublic?: boolean;
  isQuery?: boolean;
  isMutation?: boolean;
  isAction?: boolean;
  exportArgs: () => string;
}>;

type FunctionKind = 'query' | 'mutation' | 'action';

const kindOf = ({ isQuery, isMutation }: RegisteredFunction): FunctionKind =>
  isQuery === true ? 'query' : isMutation === true ? 'mutation' : 'action';

/** Argument names that would let a client claim privileges it was never given. */
const PRIVILEGED_ARG_NAMES: ReadonlySet<string> = new Set([
  'role',
  'trustedLender',
  'ownerId',
  'userId',
  'tokenIdentifier',
]);

const isRegisteredFunction = (value: unknown): value is RegisteredFunction =>
  typeof value === 'function' &&
  ('isQuery' in value || 'isMutation' in value || 'isAction' in value);

/** Every public query, mutation and action in convex/, as `module:export`. */
const listPublicFunctions = async () => {
  // Skip generated code and multi-dot files (tests, setup): Convex does not deploy those.
  const entries = Object.entries(modules).filter(
    ([path]) => !path.includes('_generated') && !/\.[^/]*\./.test(path.slice(2)),
  );
  const loaded = await Promise.all(
    entries.map(async ([path, load]) => [path, (await load()) as Record<string, unknown>] as const),
  );
  return loaded.flatMap(([path, exports]) =>
    Object.entries(exports)
      .filter((entry): entry is [string, RegisteredFunction] => {
        const [, value] = entry;
        return isRegisteredFunction(value) && value.isPublic === true;
      })
      .map(([name, value]) => ({
        name: `${path.slice(2).replace(/\.ts$/, '')}:${name}`,
        kind: kindOf(value),
        argNames: Object.keys(
          (JSON.parse(value.exportArgs()) as { value?: Record<string, unknown> }).value ?? {},
        ),
      })),
  );
};

describe('public Convex functions', () => {
  test('should discover the registered public functions', async () => {
    const actual = (await listPublicFunctions()).map(({ name }) => name).toSorted();
    const expected = Object.keys(SAMPLE_ARGS)
      .concat([...PUBLIC_BY_DESIGN])
      .toSorted();

    expect(actual).toEqual(expected);
  });

  test('given a signed-out caller, should reject every non-public function with UNAUTHENTICATED', async () => {
    const t = createTest();
    const functions = (await listPublicFunctions()).filter(
      ({ name }) => !PUBLIC_BY_DESIGN.has(name),
    );
    const outcomes = await Promise.all(
      functions.map(async ({ name, kind }) => {
        const args = SAMPLE_ARGS[name] ?? {};
        const call =
          kind === 'query'
            ? t.query(makeFunctionReference<'query'>(name), args)
            : kind === 'mutation'
              ? t.mutation(makeFunctionReference<'mutation'>(name), args)
              : t.action(makeFunctionReference<'action'>(name), args);
        return [name, await outcomeOf(call)] as const;
      }),
    );

    const actual = outcomes.filter(([, code]) => code !== 'UNAUTHENTICATED');
    const expected: readonly (readonly [string, string])[] = [];

    expect(actual).toEqual(expected);
  });

  test('given every public function, should accept no argument that names a privilege or owner', async () => {
    const functions = await listPublicFunctions();

    const actual = functions.flatMap(({ name, argNames }) =>
      argNames.filter((arg) => PRIVILEGED_ARG_NAMES.has(arg)).map((arg) => `${name}(${arg})`),
    );
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });
});
