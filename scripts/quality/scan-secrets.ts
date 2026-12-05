import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findSecrets } from './secrets.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const MAX_BYTES = 1_000_000;
const SKIPPED_FILES = /(^|\/)package-lock\.json$|\.(png|jpe?g|gif|webp|ico|pdf|woff2?|ttf|zip)$/i;

/** Files git would commit: tracked plus untracked-but-not-ignored. */
const listCandidateFiles = (cwd: string): readonly string[] =>
  execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd,
    encoding: 'utf8',
  })
    .split('\0')
    .filter((file) => file !== '' && !SKIPPED_FILES.test(file));

const isScannable = (absolutePath: string): boolean => {
  try {
    const stats = statSync(absolutePath);
    return stats.isFile() && stats.size <= MAX_BYTES;
  } catch {
    // Deleted in the working tree but still in the index: nothing to scan.
    return false;
  }
};

/** `path:line rule` for each secret-looking line in the repository; never prints the value. */
export const scanRepository = (cwd: string): readonly string[] =>
  listCandidateFiles(cwd)
    .filter((file) => isScannable(path.join(cwd, file)))
    .flatMap((file) =>
      findSecrets(readFileSync(path.join(cwd, file), 'utf8')).map(
        ({ rule, line }) => `${file}:${String(line)} ${rule}`,
      ),
    );

const main = (): void => {
  const findings = scanRepository(ROOT);
  if (findings.length === 0) {
    console.log('guard:secrets — no secrets found');
    return;
  }
  console.error(findings.join('\n'));
  console.error(
    `guard:secrets — ${String(findings.length)} finding(s). Move the value to an environment ` +
      'variable or n8n credential. For a reviewed false positive, add the comment ' +
      '"pragma: allowlist secret" on that line.',
  );
  process.exitCode = 1;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
