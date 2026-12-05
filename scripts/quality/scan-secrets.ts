import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { ReadResult, Source } from './scan.ts';
import { UNREADABLE, scanSource } from './scan.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const SKIPPED_FILES = /(^|\/)package-lock\.json$|\.(png|jpe?g|gif|webp|ico|pdf|woff2?|ttf|zip)$/i;

const git = (args: readonly string[]): Buffer =>
  execFileSync('git', args, { cwd: ROOT, maxBuffer: 256 * 1024 * 1024 });

const splitNul = (output: Buffer): readonly string[] =>
  output
    .toString('utf8')
    .split('\0')
    .filter((file) => file !== '' && !SKIPPED_FILES.test(file));

const isMissingFile = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT';

/** Regular files only: a symlink's target is scanned under its own path. */
const readFromDisk = (file: string): ReadResult => {
  try {
    const absolutePath = path.join(ROOT, file);
    return lstatSync(absolutePath).isFile() ? readFileSync(absolutePath) : undefined;
  } catch (error) {
    // Deleted in the working tree but still in the index: nothing on disk to scan.
    // Any other error (permissions, I/O) fails closed.
    return isMissingFile(error) ? undefined : UNREADABLE;
  }
};

const readStagedBlob = (file: string): ReadResult => {
  try {
    return git(['show', `:${file}`]);
  } catch {
    return UNREADABLE;
  }
};

/** Everything git would commit: tracked plus untracked-but-not-ignored, as on disk. */
const WORKING_TREE: Source = {
  list: () => splitNul(git(['ls-files', '-z', '--cached', '--others', '--exclude-standard'])),
  read: readFromDisk,
};

/** Exactly the blobs being committed, so a secret removed only from the working copy still fails. */
const STAGED: Source = {
  list: () => splitNul(git(['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR'])),
  read: readStagedBlob,
};

const main = (): void => {
  const findings = scanSource(process.argv.includes('--staged') ? STAGED : WORKING_TREE);
  if (findings.length === 0) {
    console.log('guard:secrets — no secrets found');
    return;
  }
  console.error(findings.join('\n'));
  console.error(
    `guard:secrets — ${String(findings.length)} finding(s). Move secrets to an environment ` +
      'variable or n8n credential. A reviewed false positive gets the comment ' +
      '"pragma: allowlist secret" on that line and a human sign-off.',
  );
  process.exitCode = 1;
};

main();
