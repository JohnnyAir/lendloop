// @vitest-environment edge-runtime
import { describe, expect, test } from 'vitest';
import { api, internal } from './_generated/api';
import { createIdentity, createTest } from './test.setup.ts';

const ALICE = createIdentity();

const errorCodeOf = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
    return 'no error';
  } catch (error) {
    const data: unknown = (error as { data?: unknown }).data;
    return typeof data === 'object' && data !== null && 'code' in data
      ? String(data.code)
      : 'not an app error';
  }
};

const readUsers = (t: ReturnType<typeof createTest>) =>
  t.run((ctx) => ctx.db.query('users').collect());

describe('users.ensureCurrent', () => {
  test('given a first sign-in, should create a user row from the token with the user role', async () => {
    const t = createTest();
    await t.withIdentity(ALICE).mutation(api.users.ensureCurrent, {});

    const actual = (await readUsers(t)).map(({ tokenIdentifier, firstName, email, role }) => ({
      tokenIdentifier,
      firstName,
      email,
      role,
    }));
    const expected = [
      {
        tokenIdentifier: 'https://clerk.example.dev|user_alice',
        firstName: 'Alice',
        email: 'alice@example.com',
        role: 'user',
      },
    ];

    expect(actual).toEqual(expected);
  });

  test('given repeated calls, should keep one row and return the same id', async () => {
    const t = createTest();
    const first = await t.withIdentity(ALICE).mutation(api.users.ensureCurrent, {});
    const second = await t.withIdentity(ALICE).mutation(api.users.ensureCurrent, {});

    const actual = { sameId: first === second, rows: (await readUsers(t)).length };
    const expected = { sameId: true, rows: 1 };

    expect(actual).toEqual(expected);
  });

  test('given a changed name and email in the token, should update the row but keep the role', async () => {
    const t = createTest();
    await t.withIdentity(ALICE).mutation(api.users.ensureCurrent, {});
    await t.mutation(internal.admin.setRole, { email: 'alice@example.com', role: 'admin' });
    await t
      .withIdentity(createIdentity({ givenName: 'Ali', email: 'Ali@Example.com' }))
      .mutation(api.users.ensureCurrent, {});

    const actual = (await readUsers(t)).map(({ firstName, email, role }) => ({
      firstName,
      email,
      role,
    }));
    const expected = [{ firstName: 'Ali', email: 'ali@example.com', role: 'admin' }];

    expect(actual).toEqual(expected);
  });

  test('given a token without a first name, should store the fallback name', async () => {
    const t = createTest();
    await t
      .withIdentity(createIdentity({ givenName: undefined }))
      .mutation(api.users.ensureCurrent, {});

    const actual = (await readUsers(t)).map(({ firstName }) => firstName);
    const expected = ['Neighbour'];

    expect(actual).toEqual(expected);
  });

  test.each([
    ['an unverified email', createIdentity({ emailVerified: false })],
    ['no verified-email claim', createIdentity({ emailVerified: undefined })],
    ['no email', createIdentity({ email: undefined })],
  ])(
    'given %s, should reject with EMAIL_UNVERIFIED and store nothing',
    async (_label, identity) => {
      const t = createTest();
      const code = await errorCodeOf(
        t.withIdentity(identity).mutation(api.users.ensureCurrent, {}),
      );

      const actual = { code, rows: (await readUsers(t)).length };
      const expected = { code: 'EMAIL_UNVERIFIED', rows: 0 };

      expect(actual).toEqual(expected);
    },
  );

  test('given a signed-out caller, should reject with UNAUTHENTICATED', async () => {
    const t = createTest();

    const actual = await errorCodeOf(t.mutation(api.users.ensureCurrent, {}));
    const expected = 'UNAUTHENTICATED';

    expect(actual).toEqual(expected);
  });

  test('given a role in the args, should reject the call before it runs', async () => {
    const t = createTest();
    const call = t
      .withIdentity(ALICE)
      // @ts-expect-error -- the args validator accepts no fields, so a role cannot be sent.
      .mutation(api.users.ensureCurrent, { role: 'admin' });

    const actual = {
      rejected: await call.then(
        () => false,
        () => true,
      ),
      rows: (await readUsers(t)).length,
    };
    const expected = { rejected: true, rows: 0 };

    expect(actual).toEqual(expected);
  });
});

describe('users.getCurrent', () => {
  test('given a registered caller, should return only their name, role and Trusted Lender mark', async () => {
    const t = createTest();
    await t.withIdentity(ALICE).mutation(api.users.ensureCurrent, {});

    const actual = await t.withIdentity(ALICE).query(api.users.getCurrent, {});
    const expected = { firstName: 'Alice', role: 'user', isTrustedLender: false };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['a signed-out caller', undefined],
    ['a signed-in caller without a user row', ALICE],
  ])('given %s, should reject with UNAUTHENTICATED', async (_label, identity) => {
    const t = createTest();
    const caller = identity === undefined ? t : t.withIdentity(identity);

    const actual = await errorCodeOf(caller.query(api.users.getCurrent, {}));
    const expected = 'UNAUTHENTICATED';

    expect(actual).toEqual(expected);
  });
});
