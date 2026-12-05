import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkWorkflowText } from './n8n-workflows.ts';

const WORKFLOW_DIR = path.resolve(import.meta.dirname, '..', '..', 'n8n', 'workflows');

const listWorkflowFiles = (dir: string): readonly string[] =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((file) => file.endsWith('.json'))
        .toSorted()
    : [];

const main = (): void => {
  const files = listWorkflowFiles(WORKFLOW_DIR);
  const violations = files.flatMap((file) =>
    checkWorkflowText(readFileSync(path.join(WORKFLOW_DIR, file), 'utf8')).map(
      (violation) => `n8n/workflows/${file}: ${violation}`,
    ),
  );
  if (violations.length > 0) {
    console.error(violations.join('\n'));
    console.error(`guard:n8n — ${String(violations.length)} violation(s)`);
    process.exitCode = 1;
    return;
  }
  console.log(`guard:n8n — ${String(files.length)} workflow file(s) checked`);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
