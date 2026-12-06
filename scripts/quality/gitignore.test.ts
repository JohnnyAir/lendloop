import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

/** True when git would ignore the path (`git check-ignore` exits 0). */
const isIgnored = (file: string): boolean => {
  try {
    execFileSync('git', ['check-ignore', '-q', '--no-index', file], { cwd: ROOT });
    return true;
  } catch {
    return false;
  }
};

describe('.gitignore', () => {
  test('given environment files, should ignore all of them except the example templates', () => {
    const files = [
      '.env',
      '.env.local',
      '.env.production.local',
      '.env.convex.local',
      '.envrc',
      '.env-prod',
      '.env.example',
      '.env.convex.example',
    ];

    const actual = files.filter(isIgnored);
    const expected = [
      '.env',
      '.env.local',
      '.env.production.local',
      '.env.convex.local',
      '.envrc',
      '.env-prod',
    ];

    expect(actual).toEqual(expected);
  });
});
