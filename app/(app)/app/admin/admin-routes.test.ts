import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const ADMIN_DIR = fileURLToPath(new URL('.', import.meta.url));
const GUARD = 'await requireAdminPageAccess();';

/** Page and route-handler files under /app/admin, at any depth, with any extension Next.js reads. */
const adminEntries = (): readonly string[] =>
  readdirSync(ADMIN_DIR, { recursive: true, encoding: 'utf8' }).filter((path) =>
    /(^|[\\/])(page|route)\.(tsx?|jsx?|mdx)$/.test(path),
  );

/** Source without comments, so a commented-out guard does not count. */
const withoutComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

/**
 * Entries the admin guard does not cover: a page that does not call it, or any route handler,
 * which renders no page and so needs a guard of its own before it may be added here.
 */
const unguarded = (paths: readonly string[], read: (path: string) => string): readonly string[] =>
  paths.filter(
    (path) => /(^|[\\/])route\.\w+$/.test(path) || !withoutComments(read(path)).includes(GUARD),
  );

describe('admin routes', () => {
  test('given every page under /app/admin, should call the admin guard', () => {
    const entries = adminEntries();

    const actual = {
      found: entries.length > 0,
      unguarded: unguarded(entries, (path) => readFileSync(join(ADMIN_DIR, path), 'utf8')),
    };
    const expected = { found: true, unguarded: [] };

    expect(actual).toEqual(expected);
  });

  test('given pages without a live guard and a route handler, should report each', () => {
    const files: Readonly<Record<string, string>> = {
      'page.tsx': `const P = async () => { ${GUARD} return null; };`,
      'a/page.ts': 'const P = () => null;',
      'b/page.tsx': `const P = () => { // ${GUARD}\n return null; };`,
      'c/page.jsx': `const P = () => { /* ${GUARD} */ return null; };`,
      'd/route.ts': `export const GET = async () => { ${GUARD} };`,
    };

    const actual = unguarded(Object.keys(files), (path) => files[path] ?? '');
    const expected = ['a/page.ts', 'b/page.tsx', 'c/page.jsx', 'd/route.ts'];

    expect(actual).toEqual(expected);
  });
});
