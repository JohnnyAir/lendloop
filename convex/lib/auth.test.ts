// @vitest-environment edge-runtime
import { describe, expect, test } from 'vitest';
import { api, internal } from '../_generated/api';
import { createIdentity, createTest } from '../test.setup.ts';
import { requireAdmin } from './auth.ts';

const ADMIN = createIdentity({ subject: 'user_admin', email: 'admin@example.com' });

const outcomeOf = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
    return 'allowed';
  } catch (error) {
    const data = (error as { data?: { code?: unknown } }).data;
    return typeof data?.code === 'string' ? data.code : 'not an app error';
  }
};

describe('requireAdmin', () => {
  test('given an admin who is demoted, should deny the very next call', async () => {
    const t = createTest();
    await t.withIdentity(ADMIN).mutation(api.users.ensureCurrent, {});
    await t.mutation(internal.admin.setRole, { email: 'admin@example.com', role: 'admin' });
    const asAdmin = t.withIdentity(ADMIN);
    const before = await outcomeOf(asAdmin.run((ctx) => requireAdmin(ctx)));
    await t.mutation(internal.admin.setRole, { email: 'admin@example.com', role: 'user' });
    const after = await outcomeOf(asAdmin.run((ctx) => requireAdmin(ctx)));

    const actual = { before, after };
    const expected = { before: 'allowed', after: 'FORBIDDEN' };

    expect(actual).toEqual(expected);
  });

  test('given a signed-out caller, should deny with UNAUTHENTICATED', async () => {
    const t = createTest();

    const actual = await outcomeOf(t.run((ctx) => requireAdmin(ctx)));
    const expected = 'UNAUTHENTICATED';

    expect(actual).toEqual(expected);
  });
});

describe('admin.setRole', () => {
  test('should not be reachable through the public api', () => {
    const actual = Object.keys(api).includes('admin');
    const expected = false;

    expect(actual).toEqual(expected);
  });

  test('given an unknown email, should reject with NOT_FOUND', async () => {
    const t = createTest();

    const actual = await outcomeOf(
      t.mutation(internal.admin.setRole, { email: 'nobody@example.com', role: 'admin' }),
    );
    const expected = 'NOT_FOUND';

    expect(actual).toEqual(expected);
  });
});
