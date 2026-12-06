// @vitest-environment edge-runtime
import { describe, expect, test } from 'vitest';
import { makeFunctionReference } from 'convex/server';
import { v, type PropertyValidators, type ValidatorJSON } from 'convex/values';
import type { Id } from './_generated/dataModel';
import { publicQuery } from './lib/functions.ts';
import { createTest, modules, outcomeOf } from './test.setup.ts';

/**
 * Public functions that need no signed-in user, each with the reason. Everything else that
 * is public must reject a signed-out caller before it reads anything.
 */
const PUBLIC_BY_DESIGN: ReadonlySet<string> = new Set<string>([
  // The public page: names and categories of available tools only.
  'tools:listPublic',
]);

/**
 * Privileged argument names a function may declare, each with the reason. Each one names the
 * target of an admin action; the caller's own role is always read from their user row.
 */
const ALLOWED_PRIVILEGED_ARGS: ReadonlySet<string> = new Set<string>([
  // The admin chooses which lender to mark or unmark.
  'admin:setTrustedLender.userId',
]);

type Fixtures = Readonly<{
  userId: Id<'users'>;
  toolId: Id<'tools'>;
  requestId: Id<'borrowRequests'>;
}>;

const PAGE = { numItems: 10, cursor: null };
const TOOL_FIELDS = {
  name: 'Drill',
  category: 'power_tools',
  condition: 'good',
  description: 'Cordless',
} as const;

/** Valid arguments for each public function, so the auth check is reached. */
const sampleArgs = ({
  userId,
  toolId,
  requestId,
}: Fixtures): Readonly<Record<string, Record<string, unknown>>> => ({
  'users:ensureCurrent': {},
  'users:getCurrent': {},
  'tools:listPublic': { asOf: '2027-01-10' },
  'tools:list': { asOf: '2027-01-10', paginationOpts: PAGE },
  'tools:listMine': { asOf: '2027-01-10', paginationOpts: PAGE },
  'tools:create': TOOL_FIELDS,
  'tools:update': { toolId, ...TOOL_FIELDS },
  'tools:remove': { toolId },
  'requests:create': { toolId, startDate: '2027-01-10', endDate: '2027-01-11' },
  'requests:approve': { requestId },
  'requests:decline': { requestId },
  'requests:cancel': { requestId },
  'requests:markReturned': { requestId },
  'requests:listMine': { paginationOpts: PAGE },
  'requests:listIncoming': { paginationOpts: PAGE },
  'requests:bookedRanges': { toolId, asOf: '2027-01-10' },
  'requests:activity': { requestId },
  'admin:removeTool': { toolId },
  'admin:listLoans': { status: 'approved', asOf: '2027-01-10', paginationOpts: PAGE },
  'admin:listUsers': { paginationOpts: PAGE },
  'admin:setTrustedLender': { userId, trusted: true },
  'admin:listAutomationFailures': { status: 'failed', paginationOpts: PAGE },
  'admin:listWorkflowFailures': { paginationOpts: PAGE },
});

/** A real tool and request, so id validators accept the sample arguments. */
const createFixtures = (): Promise<Fixtures> =>
  createTest().run(async (ctx) => {
    const ownerId = await ctx.db.insert('users', {
      tokenIdentifier: 'issuer|owner',
      firstName: 'Owner',
      email: 'owner@example.com',
      role: 'user',
    });
    const toolId = await ctx.db.insert('tools', {
      ownerId,
      ...TOOL_FIELDS,
      listing: { status: 'listed' },
      updatedAt: 0,
    });
    const requestId = await ctx.db.insert('borrowRequests', {
      toolId,
      ownerId,
      borrowerId: ownerId,
      startDate: '2027-01-10',
      endDate: '2027-01-11',
      state: { status: 'pending' },
    });
    return { userId: ownerId, toolId, requestId };
  });

type RegisteredFunction = Readonly<{
  isPublic?: boolean;
  isQuery?: boolean;
  isMutation?: boolean;
  isAction?: boolean;
  exportArgs: () => string;
}>;

type FunctionKind = 'query' | 'mutation' | 'action';

const kindOf = ({ isQuery, isMutation }: RegisteredFunction): FunctionKind => {
  if (isQuery === true) return 'query';
  if (isMutation === true) return 'mutation';
  return 'action';
};

/** Argument names that would let a client claim privileges it was never given. */
const PRIVILEGED_ARG_NAMES: ReadonlySet<string> = new Set([
  'role',
  'trustedLender',
  'ownerId',
  'userId',
  'tokenIdentifier',
]);

/**
 * Every place in a validator tree that lets a client send a privilege: a field named in
 * PRIVILEGED_ARG_NAMES at any depth, or `any`/`record`/`function`, whose contents are not
 * checked here.
 */
const findPrivilegeLeaks = (json: ValidatorJSON, path: string): readonly string[] => {
  switch (json.type) {
    case 'any':
    case 'record':
    case 'function':
      return [`${path}: ${json.type}`];
    case 'object':
      return Object.entries(json.value).flatMap(([field, { fieldType }]) => [
        ...(PRIVILEGED_ARG_NAMES.has(field) ? [`${path}.${field}`] : []),
        ...findPrivilegeLeaks(fieldType, `${path}.${field}`),
      ]);
    case 'union':
      return json.value.flatMap((member) => findPrivilegeLeaks(member, path));
    case 'array':
      return findPrivilegeLeaks(json.value, `${path}[]`);
    case 'null':
    case 'number':
    case 'bigint':
    case 'boolean':
    case 'string':
    case 'bytes':
    case 'literal':
    case 'id':
    case 'commitTs':
      return [];
  }
};

/** Problems with a public function's declared arguments; arguments must be an object. */
const auditArgs = (name: string, json: ValidatorJSON): readonly string[] =>
  json.type === 'object'
    ? findPrivilegeLeaks(json, name)
    : [`${name}: arguments must be an object validator, got ${json.type}`];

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
        args: JSON.parse(value.exportArgs()) as ValidatorJSON,
      })),
  );
};

describe('public Convex functions', () => {
  const callByKind = (kind: FunctionKind, name: string, args: Record<string, unknown>) => {
    const t = createTest();
    switch (kind) {
      case 'query':
        return t.query(makeFunctionReference<'query'>(name), args);
      case 'mutation':
        return t.mutation(makeFunctionReference<'mutation'>(name), args);
      case 'action':
        return t.action(makeFunctionReference<'action'>(name), args);
    }
  };

  test('should discover the registered public functions', async () => {
    const actual = (await listPublicFunctions()).map(({ name }) => name).toSorted();
    const expected = Object.keys(sampleArgs(await createFixtures())).toSorted();

    expect(actual).toEqual(expected);
  });

  test('given a signed-out caller, should reject every non-public function with UNAUTHENTICATED', async () => {
    const samples = sampleArgs(await createFixtures());
    const functions = (await listPublicFunctions()).filter(
      ({ name }) => !PUBLIC_BY_DESIGN.has(name),
    );
    const outcomes = await Promise.all(
      functions.map(async ({ name, kind }) => {
        const args = samples[name] ?? {};
        return [name, await outcomeOf(callByKind(kind, name, args))] as const;
      }),
    );

    const actual = outcomes.filter(([, code]) => code !== 'UNAUTHENTICATED');
    const expected: readonly (readonly [string, string])[] = [];

    expect(actual).toEqual(expected);
  });

  test('given every public function, should declare object args that name no privilege or owner', async () => {
    const functions = await listPublicFunctions();

    const actual = functions
      .flatMap(({ name, args }) => auditArgs(name, args))
      .filter((leak) => !ALLOWED_PRIVILEGED_ARGS.has(leak));
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });

  test('given the privileged-argument allow-list, should name only arguments that exist', async () => {
    const leaks = new Set(
      (await listPublicFunctions()).flatMap(({ name, args }) => auditArgs(name, args)),
    );

    const actual = [...ALLOWED_PRIVILEGED_ARGS].filter((entry) => !leaks.has(entry));
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });
});

/** The args JSON Convex exports for a function declared with these args. */
const exportedArgs = (args: PropertyValidators | undefined): ValidatorJSON => {
  const registered: unknown = publicQuery({ args, handler: () => null });
  if (!isRegisteredFunction(registered)) throw new Error('expected a registered function');
  return JSON.parse(registered.exportArgs()) as ValidatorJSON;
};

describe('auditArgs', () => {
  test.each([
    ['plain object args', exportedArgs({ toolId: v.string() }), []],
    [
      'no args declared (exported as any)',
      exportedArgs(undefined),
      ['f: arguments must be an object validator, got any'],
    ],
    ['a top-level role', exportedArgs({ role: v.string() }), ['f.role']],
    [
      'a role nested in an object',
      exportedArgs({ patch: v.object({ role: v.string() }) }),
      ['f.patch.role'],
    ],
    [
      'an owner id inside a union member',
      exportedArgs({ by: v.union(v.null(), v.object({ ownerId: v.string() })) }),
      ['f.by.ownerId'],
    ],
    [
      'a record, which accepts any field name',
      exportedArgs({ fields: v.record(v.string(), v.string()) }),
      ['f.fields: record'],
    ],
    ['an any inside an array', exportedArgs({ items: v.array(v.any()) }), ['f.items[]: any']],
  ])('given %s, should report %j', (_label, json, expected) => {
    const actual = auditArgs('f', json);

    expect(actual).toEqual(expected);
  });
});
