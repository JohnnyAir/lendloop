/** Entry point for `npm run env:convex`; the logic and its rules are in ./convex-env.ts. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import {
  CONVEX_ENV_FILE,
  findUnreadTargets,
  syncConvexEnv,
  toCliEnv,
  type EnvEntries,
} from './convex-env.ts';

type EnvFile = Readonly<{ raw: string; entries: EnvEntries }>;

const readEnvFile = (file: string): EnvFile | null => {
  if (!existsSync(file)) return null;
  const raw = readFileSync(file, 'utf8');
  return { raw, entries: parseEnv(raw) as EnvEntries };
};

const cliFiles = [readEnvFile('.env.local'), readEnvFile('.env')].filter((file) => file !== null);
const local = readEnvFile('.env.local')?.entries ?? {};

const { exitCode, lines } = syncConvexEnv({
  file: readEnvFile(CONVEX_ENV_FILE)?.entries ?? null,
  local,
  cliEnv: toCliEnv([process.env, ...cliFiles.map(({ entries }) => entries)]),
  unreadTargets: cliFiles.flatMap(({ raw, entries }) => findUnreadTargets(raw, entries)),
  runConvex: (args, input) =>
    execFileSync('npx', ['--no-install', 'convex', ...args], {
      encoding: 'utf8',
      input: input ?? '',
      stdio: ['pipe', 'pipe', 'inherit'],
    }),
});

console.log(lines.join('\n'));
process.exitCode = exitCode;
