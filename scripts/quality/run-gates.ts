import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { GateResult } from './gates.ts';
import {
  findMissingScripts,
  formatSummary,
  hasNextApp,
  isPassing,
  parseProfile,
  planGates,
  runWaves,
} from './gates.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const execFileAsync = promisify(execFile);

type ExecFailure = Readonly<{ stdout?: string; stderr?: string }>;

/** Runs one npm script with its output captured, so parallel gates print in readable blocks. */
const runNpmScript = async (name: string): Promise<GateResult> => {
  const startedAt = performance.now();
  const elapsed = () => Math.round(performance.now() - startedAt);
  try {
    const { stdout, stderr } = await execFileAsync('npm', ['run', '--silent', name], {
      cwd: ROOT,
      maxBuffer: MAX_OUTPUT_BYTES,
    });
    return { name, status: 'pass', durationMs: elapsed(), output: `${stdout}${stderr}` };
  } catch (error) {
    const { stdout = '', stderr = '' } = error as ExecFailure;
    return { name, status: 'fail', durationMs: elapsed(), output: `${stdout}${stderr}` };
  }
};

const printResult = ({ name, status, output }: GateResult): void => {
  console.log(`\n── ${name}: ${status} ${'─'.repeat(Math.max(0, 60 - name.length))}`);
  if (output.trim() !== '') console.log(output.trimEnd());
};

const main = async (): Promise<void> => {
  const profile = parseProfile(process.argv[2]);
  const packageJson = JSON.parse(
    readFileSync(path.join(ROOT, 'package.json'), 'utf8'),
  ) as Parameters<typeof hasNextApp>[0];
  const waves = planGates({ profile, hasApp: hasNextApp(packageJson) });
  const missing = findMissingScripts({ waves, ...packageJson });
  const results =
    missing.length > 0
      ? missing.map((name): GateResult => ({ name, status: 'missing', durationMs: 0, output: '' }))
      : await runWaves(waves, async (name) => {
          const result = await runNpmScript(name);
          printResult(result);
          return result;
        });

  console.log(`\nquality:${profile} summary\n${formatSummary(results)}`);
  if (!isPassing(results)) process.exitCode = 1;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
