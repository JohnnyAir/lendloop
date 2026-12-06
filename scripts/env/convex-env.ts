/**
 * `npm run env:convex` (run before `npm run dev`): copies `.env.convex.local` to the Convex
 * development deployment and reports by name what the deployment has. See README: Convex
 * variables. Nothing here prints or returns a variable's value: only names leave this module.
 */
import {
  OPTIONAL_ENV_NAMES,
  REQUIRED_ENV_NAMES,
  SECRET_ENV_NAMES,
  type EnvSource,
} from '../../convex/env.ts';

/** The git-ignored file that holds the deployment's variables. */
export const CONVEX_ENV_FILE = '.env.convex.local';

export type EnvEntries = Readonly<Record<string, string>>;

const KNOWN_NAMES: ReadonlySet<string> = new Set([...REQUIRED_ENV_NAMES, ...OPTIONAL_ENV_NAMES]);

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Prefixes the Convex CLI writes for development deployments and their deploy keys. */
const DEV_DEPLOYMENT_PREFIXES = ['dev:', 'local:', 'anonymous:anonymous-'] as const;

/** Variables that choose a Convex Cloud deployment. */
const DEPLOYMENT_VARIABLES = [
  'CONVEX_DEPLOY_KEY',
  'CONVEX_DEPLOYMENT_TOKEN',
  'CONVEX_DEPLOYMENT',
] as const;

/** Every variable that decides which deployment the CLI targets. */
const TARGET_VARIABLES = [...DEPLOYMENT_VARIABLES, 'CONVEX_SELF_HOSTED_URL'] as const;

const isFilled = (value: string | undefined): value is string =>
  value !== undefined && value.trim() !== '';

/** Entries with a value. A blank line in the file means "not set here", never "set to empty". */
export const dropBlankEntries = (entries: EnvEntries): EnvEntries =>
  Object.fromEntries(Object.entries(entries).filter(([, value]) => isFilled(value)));

/**
 * The target variables from the process environment, then `.env.local`, then `.env`, the
 * order in which the Convex CLI reads them. A blank value falls through to the next source
 * here, where the CLI would stop at it, so the guard sees at least what the CLI sees.
 */
export const toCliEnv = (sources: readonly EnvSource[]): EnvEntries =>
  Object.fromEntries(
    sources
      .toReversed()
      .flatMap((source) => Object.entries(source))
      .filter((entry): entry is [string, string] => isFilled(entry[1])),
  );

/**
 * Target variables a file mentions but the parsed copy lacks. The CLI parses `.env` files with
 * dotenv, which accepts lines (such as `NAME: value`) that Node's parser skips; a target the
 * guard cannot read is treated as unsafe.
 */
export const findUnreadTargets = (raw: string, parsed: EnvEntries): readonly string[] => {
  const keys = raw.split('\n').map((line) => /^\s*(?:export\s+)?(\w+)/u.exec(line)?.[1]);
  return TARGET_VARIABLES.filter((name) => parsed[name] === undefined && keys.includes(name));
};

const isLoopbackUrl = (value: string): boolean =>
  URL.canParse(value) && LOOPBACK_HOSTS.has(new URL(value).hostname);

const isDevTarget = (value: string): boolean =>
  DEV_DEPLOYMENT_PREFIXES.some((prefix) => value.trim().startsWith(prefix));

export type Target = Readonly<{ kind: 'allowed' }> | Readonly<{ kind: 'refused'; reason: string }>;

/**
 * Allows only a target labelled for development: a self-hosted backend on a loopback address,
 * or a `dev:`, `local:` or `anonymous:anonymous-` deployment or deploy key, as the Convex CLI
 * writes them. Anything else, including legacy keys and names without a type prefix, may be
 * production and is refused. The label is trusted: a hand-edited `dev:<prod name>` is not
 * detected.
 */
export const checkTarget = (cliEnv: EnvEntries): Target => {
  const selfHosted = cliEnv.CONVEX_SELF_HOSTED_URL;
  const chosen = DEPLOYMENT_VARIABLES.filter((name) => cliEnv[name] !== undefined);
  const notDev = chosen.filter((name) => !isDevTarget(cliEnv[name] ?? ''));
  if (selfHosted !== undefined && !isLoopbackUrl(selfHosted)) {
    return { kind: 'refused', reason: 'CONVEX_SELF_HOSTED_URL is not on this machine' };
  }
  if (notDev.length > 0) {
    return { kind: 'refused', reason: `${notDev.join(', ')} does not name a dev deployment` };
  }
  return selfHosted === undefined && chosen.length === 0
    ? { kind: 'refused', reason: 'no Convex deployment is configured' }
    : { kind: 'allowed' };
};

/**
 * Shared HMAC secrets whose value differs between the two files. These are local files the
 * developer owns, so a plain comparison is fine; server code compares secrets in constant time.
 */
export const findMismatches = (left: EnvEntries, right: EnvEntries): readonly string[] =>
  SECRET_ENV_NAMES.filter(
    (name) => isFilled(left[name]) && isFilled(right[name]) && left[name] !== right[name],
  );

/** Names from `convex env list --names-only` stdout, one per line. */
export const parseNameList = (output: string): readonly string[] =>
  output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^[A-Za-z_][A-Za-z0-9_]*$/u.test(line));

export type EnvReport = Readonly<{
  synced: readonly string[];
  /** Copying stopped at a failure; these were not copied. */
  notSynced: readonly string[];
  /** Required names the deployment lacks. Functions that read them fail closed. */
  missing: readonly string[];
  /** Blank in the file but still set on the deployment: a blank value never clears one. */
  blankButSet: readonly string[];
  /** Set on the deployment, but the file does not mention them. */
  untracked: readonly string[];
  /** In the file but read by no Convex function, usually a typo. Never copied. */
  unknown: readonly string[];
  /** HMAC secrets that differ from the copy n8n reads in `.env.local`. */
  mismatched: readonly string[];
}>;

const LABELS: Readonly<Record<Exclude<keyof EnvReport, 'synced'>, string>> = {
  notSynced: 'not synced',
  missing: 'missing (required)',
  blankButSet: `blank in ${CONVEX_ENV_FILE} but still set (npx convex env remove <NAME>)`,
  untracked: `set on the deployment but not in ${CONVEX_ENV_FILE}`,
  unknown: 'not read by any Convex function, so not synced',
  mismatched: 'different from the value n8n reads in .env.local',
};

/** Human-readable lines for the report, names only. */
export const formatReport = (report: EnvReport): readonly string[] => [
  `Convex env: synced ${report.synced.length > 0 ? report.synced.join(', ') : 'nothing'} from ${CONVEX_ENV_FILE}`,
  ...Object.entries(LABELS)
    .map(([key, label]) => [label, report[key as keyof typeof LABELS]] as const)
    .filter(([, names]) => names.length > 0)
    .map(([label, names]) => `  ${label}: ${names.join(', ')}`),
];

/** Runs the Convex CLI with these arguments and `input` on stdin, returning stdout. */
export type RunConvex = (args: readonly string[], input?: string) => string;

export type SyncInput = Readonly<{
  /** `.env.convex.local`, or null when it does not exist. */
  file: EnvEntries | null;
  /** `.env.local`, where n8n's copy of the HMAC secrets lives. */
  local: EnvEntries;
  cliEnv: EnvEntries;
  /** Target variables in `.env.local` or `.env` that could not be parsed (findUnreadTargets). */
  unreadTargets?: readonly string[];
  runConvex: RunConvex;
}>;

export type SyncResult = Readonly<{ exitCode: 0 | 1; lines: readonly string[] }>;

const UNREACHABLE = [
  '  not checked: missing, blank and untracked names (the deployment could not be read)',
  'Convex env: the Convex CLI failed (see above). Is the deployment reachable (local stack: npm run dev:stack)?',
];

/** Runs one CLI call; a failure is a value, so the caller can still report what happened. */
const attempt = <T>(run: () => T): T | null => {
  try {
    return run();
  } catch {
    return null;
  }
};

/**
 * Copies each known, filled variable from the file to the deployment, one CLI call per
 * variable with the value on stdin (never in argv), then compares names with the deployment.
 * Refuses, before any call, a target that is not known to be for development.
 */
export const syncConvexEnv = ({
  file,
  local,
  cliEnv,
  unreadTargets = [],
  runConvex,
}: SyncInput): SyncResult => {
  if (file === null) {
    return {
      exitCode: 0,
      lines: [`Convex env: no ${CONVEX_ENV_FILE}; copy .env.convex.example to start one.`],
    };
  }
  const target: Target =
    unreadTargets.length > 0
      ? { kind: 'refused', reason: `${unreadTargets.join(', ')} could not be read` }
      : checkTarget(cliEnv);
  if (target.kind === 'refused') {
    return {
      exitCode: 1,
      lines: [`Convex env: not synced, because ${target.reason}. Only dev deployments are synced.`],
    };
  }
  const filled = dropBlankEntries(file);
  const toSync = Object.keys(filled)
    .filter((name) => KNOWN_NAMES.has(name))
    .toSorted();
  const failedAt = toSync.findIndex(
    (name) => attempt(() => runConvex(['env', 'set', name], filled[name])) === null,
  );
  const base = {
    synced: failedAt === -1 ? toSync : toSync.slice(0, failedAt),
    notSynced: failedAt === -1 ? [] : toSync.slice(failedAt),
    unknown: Object.keys(file)
      .filter((name) => !KNOWN_NAMES.has(name))
      .toSorted(),
    mismatched: findMismatches(filled, local),
  };
  const listed = failedAt === -1 ? attempt(() => runConvex(['env', 'list', '--names-only'])) : null;
  if (listed === null) {
    const report = { ...base, missing: [], blankButSet: [], untracked: [] };
    return { exitCode: 1, lines: [...formatReport(report), ...UNREACHABLE] };
  }
  const deployment = parseNameList(listed);
  const inFile = new Set(Object.keys(file));
  const report: EnvReport = {
    ...base,
    missing: REQUIRED_ENV_NAMES.filter((name) => !deployment.includes(name)).toSorted(),
    blankButSet: Object.keys(file)
      .filter((name) => !isFilled(file[name]) && deployment.includes(name))
      .toSorted(),
    untracked: deployment.filter((name) => !inFile.has(name)).toSorted(),
  };
  return { exitCode: 0, lines: formatReport(report) };
};
