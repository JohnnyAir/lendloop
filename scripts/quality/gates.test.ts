import { describe, expect, test } from 'vitest';
import type { GateResult } from './gates.ts';
import {
  findMissingScripts,
  formatSummary,
  hasNextApp,
  isPassing,
  parseProfile,
  planGates,
  reportMissing,
  runWaves,
} from './gates.ts';

const createResult = ({
  name = 'lint',
  status = 'pass',
  durationMs = 0,
  output = '',
}: Partial<GateResult> = {}): GateResult => ({ name, status, durationMs, output });

const createRunner =
  ({ failing = [] as readonly string[] } = {}) =>
  (name: string): Promise<GateResult> =>
    Promise.resolve(createResult({ name, status: failing.includes(name) ? 'fail' : 'pass' }));

describe('planGates', () => {
  test('given the agent profile without an app, should add audit and no build', () => {
    const actual = planGates({ profile: 'agent', hasApp: false });
    const expected = [
      ['typecheck', 'lint', 'format:check', 'test', 'guard:secrets', 'guard:n8n', 'audit'],
    ];

    expect(actual).toEqual(expected);
  });

  test('given the agent profile with an app, should run build after the first wave', () => {
    const actual = planGates({ profile: 'agent', hasApp: true }).at(-1);
    const expected = ['build'];

    expect(actual).toEqual(expected);
  });

  test('given the fast profile, should skip audit and build', () => {
    const actual = planGates({ profile: 'fast', hasApp: true }).flat();
    const expected = ['typecheck', 'lint', 'format:check', 'test', 'guard:secrets', 'guard:n8n'];

    expect(actual).toEqual(expected);
  });
});

describe('hasNextApp', () => {
  test('given next in dependencies, should be true', () => {
    const actual = hasNextApp({ dependencies: { next: '16.0.0' } });
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given next only in devDependencies, should be false', () => {
    const actual = hasNextApp({ devDependencies: { next: '16.0.0' } });
    const expected = false;

    expect(actual).toEqual(expected);
  });

  test('given no dependencies, should be false', () => {
    const actual = hasNextApp({});
    const expected = false;

    expect(actual).toEqual(expected);
  });
});

describe('findMissingScripts', () => {
  test('given a gate with no npm script, should report it', () => {
    const actual = findMissingScripts({
      waves: [['lint', 'build']],
      scripts: { lint: 'eslint .' },
    });
    const expected = ['build'];

    expect(actual).toEqual(expected);
  });
});

describe('parseProfile', () => {
  test('given no argument, should default to agent', () => {
    const actual = parseProfile();
    const expected = 'agent';

    expect(actual).toEqual(expected);
  });

  test('given an unknown profile, should throw rather than run fewer gates', () => {
    const actual = () => parseProfile('quick');

    expect(actual).toThrow('unknown gate profile "quick"');
  });
});

describe('runWaves', () => {
  test('given every gate passes, should run every wave', async () => {
    const actual = (await runWaves([['lint', 'test'], ['build']], createRunner())).map(
      ({ name, status }) => `${name}:${status}`,
    );
    const expected = ['lint:pass', 'test:pass', 'build:pass'];

    expect(actual).toEqual(expected);
  });

  test('given a failure in the first wave, should report later gates as not-run', async () => {
    const actual = (
      await runWaves([['lint', 'test'], ['build']], createRunner({ failing: ['test'] }))
    ).map(({ name, status }) => `${name}:${status}`);
    const expected = ['lint:pass', 'test:fail', 'build:not-run'];

    expect(actual).toEqual(expected);
  });
});

describe('reportMissing', () => {
  test('given a missing gate, should mark it missing and every other gate not-run', () => {
    const actual = reportMissing([['lint', 'test'], ['build']], ['test']).map(
      ({ name, status }) => `${name}:${status}`,
    );
    const expected = ['lint:not-run', 'test:missing', 'build:not-run'];

    expect(actual).toEqual(expected);
  });
});

describe('isPassing', () => {
  test('given every gate passes, should pass', () => {
    const actual = isPassing([createResult(), createResult({ name: 'test' })]);
    const expected = true;

    expect(actual).toEqual(expected);
  });

  test('given no results, should not pass', () => {
    const actual = isPassing([]);
    const expected = false;

    expect(actual).toEqual(expected);
  });

  test('given a missing gate, should not pass', () => {
    const actual = isPassing([createResult(), createResult({ name: 'build', status: 'missing' })]);
    const expected = false;

    expect(actual).toEqual(expected);
  });
});

describe('formatSummary', () => {
  test('given only passing gates, should end with GATES: pass', () => {
    const actual = formatSummary([createResult()]);
    const expected = 'pass    lint\nGATES: pass';

    expect(actual).toEqual(expected);
  });

  test('given a failure, should end with GATES: fail', () => {
    const actual = formatSummary([
      createResult({ durationMs: 1500 }),
      createResult({ name: 'test', status: 'fail' }),
    ]);
    const expected = 'pass    lint (1.5s)\nfail    test\nGATES: fail';

    expect(actual).toEqual(expected);
  });
});
