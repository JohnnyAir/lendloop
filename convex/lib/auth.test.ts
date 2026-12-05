// @vitest-environment edge-runtime
import { describe, expect, test } from 'vitest';
import { api, internal } from '../_generated/api';
import { setRole } from '../admin.ts';
import { createIdentity, createTest, outcomeOf } from '../test.setup.ts';
import { requireAdmin } from './auth.ts';

const ADMIN = createIdentity({ subject: 'user_admin', email: 'admin@example.com' });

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
  test('should be registered as internal, so no client can call it', () => {
    const { isInternal, isPublic } = setRole as { isInternal?: boolean; isPublic?: boolean };

    const actual = { isInternal, isPublic };
    const expected = { isInternal: true, isPublic: undefined };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['an unknown email', 'nobody@example.com', 'NOT_FOUND'],
    ['a malformed email', 'not-an-email', 'INVALID_INPUT'],
  ])('given %s, should reject with %s', async (_label, email, expected) => {
    const t = createTest();

    const actual = await outcomeOf(t.mutation(internal.admin.setRole, { email, role: 'admin' }));

    expect(actual).toEqual(expected);
  });

  test('given two accounts with the same email, should refuse with CONFLICT and change neither', async () => {
    const t = createTest();
    await t
      .withIdentity(createIdentity({ subject: 'user_old' }))
      .mutation(api.users.ensureCurrent, {});
    await t
      .withIdentity(createIdentity({ subject: 'user_new' }))
      .mutation(api.users.ensureCurrent, {});
    const outcome = await outcomeOf(
      t.mutation(internal.admin.setRole, { email: 'alice@example.com', role: 'admin' }),
    );
    const roles = await t.run(async (ctx) =>
      (await ctx.db.query('users').collect()).map(({ role }) => role),
    );

    const actual = { outcome, roles };
    const expected = { outcome: 'CONFLICT', roles: ['user', 'user'] };

    expect(actual).toEqual(expected);
  });
});
