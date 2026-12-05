import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Mirrors the `@/*` path in tsconfig.json.
    alias: { '@': fileURLToPath(new URL('./', import.meta.url)) },
  },
  test: {
    // convex-test must be transformed by Vite so it can load the modules from import.meta.glob.
    server: { deps: { inline: ['convex-test'] } },
    exclude: [...configDefaults.exclude, '.claude/worktrees/**', '.next/**'],
  },
});
