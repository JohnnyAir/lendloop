import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { findSecrets } from './secrets.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const MAX_BYTES = 1_000_000;
const SKIPPED_FILES = /(^|\/)package-lock\.json$|\.(png|jpe?g|gif|webp|ico|pdf|woff2?|ttf|zip)$/i;

type Source = Readonly<{
  /** Files to scan. */
  list: () => readonly string[];
  /** File content, or undefined when there is nothing to read (deleted, symlink). */
  read: (file: string) => Buffer | undefined;
}>;

const git = (args: readonly string[]): Buffer =>
  execFileSync('git', args, { cwd: ROOT, maxBuffer: 256 * 1024 * 1024 });

const splitNul = (output: Buffer): readonly string[] =>
  output
    .toString('utf8')
    .split('\0')
    .filter((file) => file !== '' && !SKIPPED_FILES.test(file));

const readOrUndefined = (args: readonly string[]): Buffer | undefined => {
  try {
    return git(args);
  } catch {
    return undefined;
  }
};

/** Regular files only: a symlink's target is scanned under its own path. */
const readFromDisk = (absolutePath: string): Buffer | undefined => {
  try {
    return lstatSync(absolutePath).isFile() ? readFileSync(absolutePath) : undefined;
  } catch {
    // Deleted in the working tree but still in the index: nothing on disk to scan.
    return undefined;
  }
};

/** Everything git would commit: tracked plus untracked-but-not-ignored, as on disk. */
const WORKING_TREE: Source = {
  list: () => splitNul(git(['ls-files', '-z', '--cached', '--others', '--exclude-standard'])),
  read: (file) => readFromDisk(path.join(ROOT, file)),
};

/** Exactly the blobs being committed, so a secret removed only from the working copy still fails. */
const STAGED: Source = {
  list: () => splitNul(git(['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR'])),
  read: (file) => readOrUndefined(['show', `:${file}`]),
};

const scanFile =
  (source: Source) =>
  (file: string): readonly string[] => {
    const content = source.read(file);
    if (content === undefined) return [];
    if (content.length > MAX_BYTES) return [`${file} skipped: larger than 1 MB, review it by hand`];
    return findSecrets(content.toString('utf8')).map(
      ({ rule, line }) => `${file}:${String(line)} ${rule}`,
    );
  };

const main = (): void => {
  const source = process.argv.includes('--staged') ? STAGED : WORKING_TREE;
  const findings = source.list().flatMap(scanFile(source));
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

main();
