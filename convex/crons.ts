import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();

// 01:05 UTC is after midnight in London in both winter (GMT) and summer (BST), so the run sees
// the new calendar date.
crons.daily(
  'expire stale pending requests',
  { hourUTC: 1, minuteUTC: 5 },
  internal.requests.expirePending,
  {},
);

export default crons;
