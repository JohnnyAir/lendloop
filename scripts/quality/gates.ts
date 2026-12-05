/** Gate profiles: `fast` for the inner loop, `agent` is the definition-of-done check. */
export type Profile = 'fast' | 'agent';

export type GateStatus = 'pass' | 'fail' | 'missing' | 'not-run';

export type GateResult = Readonly<{
  name: string;
  status: GateStatus;
  durationMs: number;
  output: string;
}>;

/** A wave runs in parallel; a later wave starts only when every gate before it passed. */
export type Waves = readonly (readonly string[])[];

export type PackageJson = Readonly<{
  scripts?: Readonly<Record<string, string>>;
  dependencies?: Readonly<Record<string, string>>;
  devDependencies?: Readonly<Record<string, string>>;
}>;

const FAST_GATES = [
  'typecheck',
  'lint',
  'format:check',
  'test',
  'guard:secrets',
  'guard:n8n',
] as const;

/**
 * Gates for a profile. `build` joins once the Next.js app exists, so it can never be
 * forgotten after scaffolding and is never faked before there is anything to build.
 */
export const planGates = ({ profile, hasApp }: { profile: Profile; hasApp: boolean }): Waves => {
  switch (profile) {
    case 'fast':
      return [FAST_GATES];
    case 'agent':
      return [[...FAST_GATES, 'audit'], ...(hasApp ? [['build']] : [])];
  }
};

/** True when the repository contains the Next.js app. */
export const hasNextApp = ({ dependencies = {} }: PackageJson): boolean => 'next' in dependencies;

/** Gates the plan needs that package.json does not define. */
export const findMissingScripts = ({ waves, scripts = {} }: { waves: Waves } & PackageJson) =>
  waves.flat().filter((name) => !(name in scripts));

export const parseProfile = (value = 'agent'): Profile => {
  switch (value) {
    case 'fast':
    case 'agent':
      return value;
    default:
      throw new Error(`unknown gate profile "${value}" (use: fast | agent)`);
  }
};

/** A result for a gate that did not run. */
export const skipGate =
  (status: 'missing' | 'not-run') =>
  (name: string): GateResult => ({ name, status, durationMs: 0, output: '' });

/** Missing gates fail the run; every other planned gate is reported as not-run. */
export const reportMissing = (waves: Waves, missing: readonly string[]): readonly GateResult[] =>
  waves.flat().map((name) => skipGate(missing.includes(name) ? 'missing' : 'not-run')(name));

/** Runs waves in order; once a wave fails, every later gate is reported as not-run. */
export const runWaves = async (
  waves: Waves,
  runGate: (name: string) => Promise<GateResult>,
): Promise<readonly GateResult[]> => {
  const [current, ...rest] = waves;
  if (current === undefined) return [];
  const results = await Promise.all(current.map(runGate));
  const isGreen = results.every(({ status }) => status === 'pass');
  return [
    ...results,
    ...(isGreen ? await runWaves(rest, runGate) : rest.flat().map(skipGate('not-run'))),
  ];
};

export const isPassing = (results: readonly GateResult[]): boolean =>
  results.length > 0 && results.every(({ status }) => status === 'pass');

/** One line per gate, ready to paste into a review or PR. */
export const formatSummary = (results: readonly GateResult[]): string =>
  [
    ...results.map(
      ({ name, status, durationMs }) =>
        `${status.padEnd(8)}${name}${durationMs > 0 ? ` (${(durationMs / 1000).toFixed(1)}s)` : ''}`,
    ),
    `GATES: ${isPassing(results) ? 'pass' : 'fail'}`,
  ].join('\n');
