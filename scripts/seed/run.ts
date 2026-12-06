/**
 * `npm run seed [-- --users 24 --seed 42]`: generates a seed plan and inserts it into the
 * Convex deployment the CLI points at (`.env.local`). The deployment must opt in with
 * `npx convex env set LENDLOOP_SEED_ENABLED true`; production never should.
 */
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { checkSeedPlan } from '../../convex/model/seed.ts';
import { toLocalDate } from '../../convex/model/time.ts';
import { generateSeedPlan } from './generate.ts';

const { values } = parseArgs({
  options: {
    users: { type: 'string', default: '24' },
    seed: { type: 'string', default: '42' },
  },
});

// The seed plan needs four borrowers besides each owner. MAX_USERS is this script's limit: the
// plan travels as one command-line argument, which Linux caps at 128 KiB, and 100 users stay
// under 85 KB. SEED_LIMITS in convex/model/seed.ts is the mutation's own ceiling.
const MIN_USERS = 5;
const MAX_USERS = 100;

const users = Number(values.users);
const seed = Number(values.seed);
if (!Number.isInteger(users) || users < MIN_USERS || users > MAX_USERS) {
  throw new Error(
    `--users must be a whole number from ${String(MIN_USERS)} to ${String(MAX_USERS)}`,
  );
}
if (!Number.isInteger(seed)) throw new Error('--seed must be a whole number');

const plan = generateSeedPlan({ seed, users, today: toLocalDate(Date.now()) });
const problems = checkSeedPlan(plan);
if (problems.length > 0) throw new Error(`Generated plan is invalid: ${problems.join('; ')}`);

// execFile, not a shell: the plan is passed as one argument and never interpreted.
const output = execFileSync(
  'npx',
  ['--no-install', 'convex', 'run', 'seed:insert', JSON.stringify(plan)],
  {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  },
);
process.stdout.write(output);
