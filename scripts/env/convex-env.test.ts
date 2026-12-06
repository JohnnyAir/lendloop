import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { describe, expect, test, vi } from 'vitest';
import { OPTIONAL_ENV_NAMES, REQUIRED_ENV_NAMES } from '../../convex/env.ts';
import {
  checkTarget,
  dropBlankEntries,
  findUnreadTargets,
  findMismatches,
  formatReport,
  parseNameList,
  syncConvexEnv,
  toCliEnv,
  type EnvEntries,
  type RunConvex,
} from './convex-env.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

const SECRET_A = 'a'.repeat(64);
const SECRET_B = 'b'.repeat(64);
const LOCAL_TARGET = { CONVEX_SELF_HOSTED_URL: 'http://127.0.0.1:3210' };

/** A fake Convex CLI that records every call and lists `deployment` as the deployment's names. */
const createCli = (
  deployment: readonly string[],
  { failOn }: Readonly<{ failOn?: string }> = {},
) => {
  const runConvex = vi.fn<RunConvex>((args) => {
    if (failOn !== undefined && args.includes(failOn)) throw new Error('Command failed');
    return args[1] === 'list' ? deployment.map((name) => `${name}\n`).join('') : '';
  });
  return {
    runConvex,
    calls: () => runConvex.mock.calls.map(([args, input]) => ({ args, input })),
  };
};

const sync = (
  file: EnvEntries | null,
  cli: ReturnType<typeof createCli>,
  overrides: Readonly<{ local?: EnvEntries; cliEnv?: EnvEntries }> = {},
) =>
  syncConvexEnv({
    file,
    local: overrides.local ?? {},
    cliEnv: overrides.cliEnv ?? LOCAL_TARGET,
    runConvex: cli.runConvex,
  });

describe('.env.convex.example', () => {
  test('given the template, should list every Convex variable and leave each one blank', () => {
    const entries = parseEnv(readFileSync(path.join(ROOT, '.env.convex.example'), 'utf8'));

    const actual = {
      names: Object.keys(entries).toSorted(),
      blank: Object.values(entries).every((value) => value === ''),
    };
    const expected = {
      names: [...REQUIRED_ENV_NAMES, ...OPTIONAL_ENV_NAMES].toSorted(),
      blank: true,
    };

    expect(actual).toEqual(expected);
  });
});

describe('dropBlankEntries', () => {
  test('given blank and filled entries, should keep only the filled ones', () => {
    const actual = dropBlankEntries({ A: 'x', B: '', C: '  ' });
    const expected = { A: 'x' };

    expect(actual).toEqual(expected);
  });
});

describe('toCliEnv', () => {
  test('given the process env, .env.local and .env, should let earlier sources win and let blanks fall through', () => {
    const actual = toCliEnv([
      { CONVEX_DEPLOYMENT: '', PATH: '/bin' },
      { CONVEX_DEPLOYMENT: 'dev:a', CONVEX_DEPLOY_KEY: '' },
      { CONVEX_DEPLOYMENT: 'prod:b', CONVEX_DEPLOY_KEY: 'prod:b|k' },
    ]);
    const expected = { PATH: '/bin', CONVEX_DEPLOYMENT: 'dev:a', CONVEX_DEPLOY_KEY: 'prod:b|k' };

    expect(actual).toEqual(expected);
  });
});

describe('checkTarget', () => {
  test.each([
    ['a loopback self-hosted backend', LOCAL_TARGET],
    ['a localhost self-hosted backend', { CONVEX_SELF_HOSTED_URL: 'http://localhost:3210' }],
    ['a dev deployment', { CONVEX_DEPLOYMENT: 'dev:joyful-capybara-123' }],
    ['a local deployment', { CONVEX_DEPLOYMENT: 'local:joyful-capybara-123' }],
    ['a dev deploy key', { CONVEX_DEPLOY_KEY: 'dev:joyful-capybara-123|key' }],
    ['an IPv6 loopback backend', { CONVEX_SELF_HOSTED_URL: 'http://[::1]:3210' }],
    ['an anonymous deployment', { CONVEX_DEPLOYMENT: 'anonymous:anonymous-lendloop' }],
    ['a loopback backend with a dev key', { ...LOCAL_TARGET, CONVEX_DEPLOY_KEY: 'dev:app|key' }],
  ])('given %s, should allow it', (_label, cliEnv) => {
    const actual = checkTarget(cliEnv);
    const expected = { kind: 'allowed' };

    expect(actual).toEqual(expected);
  });

  test.each([
    ['nothing configured', {}, 'no Convex deployment is configured'],
    [
      'a remote self-hosted backend',
      { CONVEX_SELF_HOSTED_URL: 'https://convex.example.com' },
      'CONVEX_SELF_HOSTED_URL is not on this machine',
    ],
    [
      'a prod deployment',
      { CONVEX_DEPLOYMENT: 'prod:joyful-capybara-123' },
      'CONVEX_DEPLOYMENT does not name a dev deployment',
    ],
    [
      'a deployment name without a type',
      { CONVEX_DEPLOYMENT: 'joyful-capybara-123' },
      'CONVEX_DEPLOYMENT does not name a dev deployment',
    ],
    [
      'a prod deployment token',
      { CONVEX_DEPLOYMENT_TOKEN: 'prod:joyful-capybara-123|key' },
      'CONVEX_DEPLOYMENT_TOKEN does not name a dev deployment',
    ],
    [
      'a legacy deploy key',
      { CONVEX_DEPLOY_KEY: 'legacykey' },
      'CONVEX_DEPLOY_KEY does not name a dev deployment',
    ],
    [
      'a project key',
      { CONVEX_DEPLOY_KEY: 'project:team:app|key' },
      'CONVEX_DEPLOY_KEY does not name a dev deployment',
    ],
    [
      'a look-alike localhost host',
      { CONVEX_SELF_HOSTED_URL: 'http://localhost.example.com:3210' },
      'CONVEX_SELF_HOSTED_URL is not on this machine',
    ],
    [
      'a look-alike loopback host',
      { CONVEX_SELF_HOSTED_URL: 'http://127.0.0.1.nip.io:3210' },
      'CONVEX_SELF_HOSTED_URL is not on this machine',
    ],
    [
      'an anonymous label on a cloud name',
      { CONVEX_DEPLOYMENT: 'anonymous:joyful-capybara-123' },
      'CONVEX_DEPLOYMENT does not name a dev deployment',
    ],
    [
      'a preview deploy key',
      { CONVEX_DEPLOY_KEY: 'preview:team:app|key' },
      'CONVEX_DEPLOY_KEY does not name a dev deployment',
    ],
    [
      'a local backend with a prod deploy key',
      { ...LOCAL_TARGET, CONVEX_DEPLOY_KEY: 'prod:app|key' },
      'CONVEX_DEPLOY_KEY does not name a dev deployment',
    ],
  ])('given %s, should refuse it', (_label, cliEnv, reason) => {
    const actual = checkTarget(cliEnv);
    const expected = { kind: 'refused', reason };

    expect(actual).toEqual(expected);
  });
});

describe('findUnreadTargets', () => {
  test('given a target line the parser skipped, should name it', () => {
    const raw =
      'CONVEX_DEPLOY_KEY: prod:app|key\nCONVEX_DEPLOYMENT=dev:app\n# CONVEX_SELF_HOSTED_URL=x\n';

    const actual = findUnreadTargets(raw, parseEnv(raw) as EnvEntries);
    const expected = ['CONVEX_DEPLOY_KEY'];

    expect(actual).toEqual(expected);
  });

  test('given parsed and blank targets, should name none', () => {
    const raw = 'export CONVEX_DEPLOYMENT=dev:app\nCONVEX_DEPLOY_KEY=\n';

    const actual = findUnreadTargets(raw, parseEnv(raw) as EnvEntries);
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });
});

describe('findMismatches', () => {
  test('given two files, should name only shared secrets both set to different values', () => {
    const actual = findMismatches(
      { N8N_WEBHOOK_SECRET: SECRET_A, CONVEX_WEBHOOK_SECRET: SECRET_A },
      { N8N_WEBHOOK_SECRET: SECRET_B, CONVEX_WEBHOOK_SECRET: '' },
    );
    const expected = ['N8N_WEBHOOK_SECRET'];

    expect(actual).toEqual(expected);
  });
});

describe('parseNameList', () => {
  test('given names-only CLI output, should return the names', () => {
    const actual = parseNameList('N8N_WEBHOOK_SECRET\nCLERK_JWT_ISSUER_DOMAIN\n');
    const expected = ['N8N_WEBHOOK_SECRET', 'CLERK_JWT_ISSUER_DOMAIN'];

    expect(actual).toEqual(expected);
  });

  test('given empty output, should return no names', () => {
    const actual = parseNameList('');
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });
});

describe('formatReport', () => {
  test('given every kind of problem, should print a line for each, with names only', () => {
    const actual = formatReport({
      synced: [],
      notSynced: ['A'],
      missing: ['B'],
      blankButSet: ['C'],
      untracked: ['D'],
      unknown: ['E'],
      mismatched: ['F'],
    });
    const expected = [
      'Convex env: synced nothing from .env.convex.local',
      '  not synced: A',
      '  missing (required): B',
      '  blank in .env.convex.local but still set (npx convex env remove <NAME>): C',
      '  set on the deployment but not in .env.convex.local: D',
      '  not read by any Convex function, so not synced: E',
      '  different from the value n8n reads in .env.local: F',
    ];

    expect(actual).toEqual(expected);
  });
});

describe('syncConvexEnv', () => {
  const FILE = {
    CLERK_JWT_ISSUER_DOMAIN: 'https://example.clerk.accounts.dev',
    N8N_REQUEST_WEBHOOK_URL: 'http://n8n:5678/webhook/request-notification',
    N8N_WEBHOOK_SECRET: SECRET_A,
    CONVEX_WEBHOOK_SECRET: SECRET_B,
    LENDLOOP_SEED_ENABLED: '',
  };
  const FULL_DEPLOYMENT = [...REQUIRED_ENV_NAMES];

  test('given a complete file, should set each value on stdin and never in argv', () => {
    const cli = createCli(FULL_DEPLOYMENT);

    const result = sync(FILE, cli);
    const actual = { exitCode: result.exitCode, calls: cli.calls() };
    const expected = {
      exitCode: 0,
      calls: [
        { args: ['env', 'set', 'CLERK_JWT_ISSUER_DOMAIN'], input: FILE.CLERK_JWT_ISSUER_DOMAIN },
        { args: ['env', 'set', 'CONVEX_WEBHOOK_SECRET'], input: SECRET_B },
        { args: ['env', 'set', 'N8N_REQUEST_WEBHOOK_URL'], input: FILE.N8N_REQUEST_WEBHOOK_URL },
        { args: ['env', 'set', 'N8N_WEBHOOK_SECRET'], input: SECRET_A },
        { args: ['env', 'list', '--names-only'], input: undefined },
      ],
    };

    expect(actual).toEqual(expected);
  });

  test('given a complete deployment, should print one line of names and no values', () => {
    const actual = sync(FILE, createCli(FULL_DEPLOYMENT)).lines;
    const expected = [
      'Convex env: synced CLERK_JWT_ISSUER_DOMAIN, CONVEX_WEBHOOK_SECRET, N8N_REQUEST_WEBHOOK_URL, N8N_WEBHOOK_SECRET from .env.convex.local',
    ];

    expect(actual).toEqual(expected);
  });

  test('given a file with gaps, should report each gap by name', () => {
    const cli = createCli(['N8N_WEBHOOK_SECRET', 'LENDLOOP_SEED_ENABLED', 'OLD_FLAG']);
    const file = { N8N_WEBHOOK_SECRET: SECRET_A, LENDLOOP_SEED_ENABLED: '', N8N_WEBHOK_URL: 'x' };

    const result = sync(file, cli, { local: { N8N_WEBHOOK_SECRET: SECRET_B } });
    const actual = {
      exitCode: result.exitCode,
      lines: result.lines,
      setNames: cli
        .calls()
        .filter(({ args }) => args[1] === 'set')
        .map(({ args }) => args[2]),
    };
    const expected = {
      exitCode: 0,
      lines: [
        'Convex env: synced N8N_WEBHOOK_SECRET from .env.convex.local',
        '  missing (required): CLERK_JWT_ISSUER_DOMAIN, CONVEX_WEBHOOK_SECRET, N8N_REQUEST_WEBHOOK_URL',
        '  blank in .env.convex.local but still set (npx convex env remove <NAME>): LENDLOOP_SEED_ENABLED',
        '  set on the deployment but not in .env.convex.local: OLD_FLAG',
        '  not read by any Convex function, so not synced: N8N_WEBHOK_URL',
        '  different from the value n8n reads in .env.local: N8N_WEBHOOK_SECRET',
      ],
      setNames: ['N8N_WEBHOOK_SECRET'],
    };

    expect(actual).toEqual(expected);
  });

  test('given a name that looks like a CLI option, should never pass it to the CLI', () => {
    const cli = createCli(FULL_DEPLOYMENT);

    sync({ '--prod': 'LENDLOOP_SEED_ENABLED=true', CONVEX_DEPLOY_KEY: 'dev:x|k' }, cli);
    const actual = cli.calls().map(({ args }) => args);
    const expected = [['env', 'list', '--names-only']];

    expect(actual).toEqual(expected);
  });

  test('given a target that is not known to be dev, should refuse before any CLI call', () => {
    const cli = createCli(FULL_DEPLOYMENT);

    const result = sync(FILE, cli, { cliEnv: { CONVEX_DEPLOYMENT_TOKEN: 'prod:app|key' } });
    const actual = { ...result, calls: cli.calls().length };
    const expected = {
      exitCode: 1,
      lines: [
        'Convex env: not synced, because CONVEX_DEPLOYMENT_TOKEN does not name a dev deployment. Only dev deployments are synced.',
      ],
      calls: 0,
    };

    expect(actual).toEqual(expected);
  });

  test('given no file, should succeed without calling the CLI', () => {
    const cli = createCli(FULL_DEPLOYMENT);

    const result = sync(null, cli);
    const actual = { exitCode: result.exitCode, calls: cli.calls().length };
    const expected = { exitCode: 0, calls: 0 };

    expect(actual).toEqual(expected);
  });

  test('given the deployment fails part way, should report what was and was not synced', () => {
    const cli = createCli(FULL_DEPLOYMENT, { failOn: 'N8N_REQUEST_WEBHOOK_URL' });

    const actual = sync(FILE, cli);
    const expected = {
      exitCode: 1,
      lines: [
        'Convex env: synced CLERK_JWT_ISSUER_DOMAIN, CONVEX_WEBHOOK_SECRET from .env.convex.local',
        '  not synced: N8N_REQUEST_WEBHOOK_URL, N8N_WEBHOOK_SECRET',
        '  not checked: missing, blank and untracked names (the deployment could not be read)',
        'Convex env: the Convex CLI failed (see above). Is the deployment reachable (local stack: npm run dev:stack)?',
      ],
    };

    expect(actual).toEqual(expected);
  });

  test('given the names cannot be listed, should fail and not report anything as missing', () => {
    const cli = createCli([], { failOn: 'list' });

    const actual = sync(FILE, cli);
    const expected = {
      exitCode: 1,
      lines: [
        'Convex env: synced CLERK_JWT_ISSUER_DOMAIN, CONVEX_WEBHOOK_SECRET, N8N_REQUEST_WEBHOOK_URL, N8N_WEBHOOK_SECRET from .env.convex.local',
        '  not checked: missing, blank and untracked names (the deployment could not be read)',
        'Convex env: the Convex CLI failed (see above). Is the deployment reachable (local stack: npm run dev:stack)?',
      ],
    };

    expect(actual).toEqual(expected);
  });

  test('given a target the guard could not read, should refuse before any CLI call', () => {
    const cli = createCli(FULL_DEPLOYMENT);

    const result = syncConvexEnv({
      file: FILE,
      local: {},
      cliEnv: LOCAL_TARGET,
      unreadTargets: ['CONVEX_DEPLOY_KEY'],
      runConvex: cli.runConvex,
    });
    const actual = { exitCode: result.exitCode, calls: cli.calls().length };
    const expected = { exitCode: 1, calls: 0 };

    expect(actual).toEqual(expected);
  });
});
