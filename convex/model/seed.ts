import { isCategory, isCondition, parseToolDescription, parseToolName } from './validators.ts';
import { parseDateRange } from './time.ts';
import { parseEmail, parseFirstName } from './users.ts';

/** Development seed data never uses a routable address: `.test` is reserved (RFC 2606). */
export const SEED_EMAIL_DOMAIN = 'example.test';

/** Seeded users cannot sign in: their token identifiers are not issued by Clerk. */
export const SEED_TOKEN_PREFIX = 'seed|';

export const SEED_LIMITS = { users: 200, tools: 1000, requests: 1000 } as const;

export const SEED_REQUEST_STATUSES = ['pending', 'approved', 'declined', 'returned'] as const;

export type SeedRequestStatus = (typeof SEED_REQUEST_STATUSES)[number];

export type SeedUser = Readonly<{ firstName: string; email: string }>;

export type SeedTool = Readonly<{
  ownerIndex: number;
  name: string;
  category: string;
  condition: string;
  description: string;
}>;

export type SeedRequest = Readonly<{
  toolIndex: number;
  borrowerIndex: number;
  startDate: string;
  endDate: string;
  status: SeedRequestStatus;
}>;

export type SeedPlan = Readonly<{
  users: readonly SeedUser[];
  tools: readonly SeedTool[];
  requests: readonly SeedRequest[];
}>;

const OPEN_STATUSES: ReadonlySet<SeedRequestStatus> = new Set(['pending', 'approved']);

const isIndexOf = (index: number, items: readonly unknown[]): boolean =>
  Number.isInteger(index) && index >= 0 && index < items.length;

const checkUser = ({ firstName, email }: SeedUser, index: number): readonly string[] => {
  const parsed = parseEmail(email);
  return [
    ...(parseFirstName(firstName) === null ? [`users[${String(index)}]: invalid first name`] : []),
    ...(parsed?.endsWith(`@${SEED_EMAIL_DOMAIN}`) !== true
      ? [`users[${String(index)}]: email must be an @${SEED_EMAIL_DOMAIN} address`]
      : []),
  ];
};

const checkTool =
  (plan: SeedPlan) =>
  (tool: SeedTool, index: number): readonly string[] => {
    const label = `tools[${String(index)}]`;
    return [
      ...(isIndexOf(tool.ownerIndex, plan.users) ? [] : [`${label}: unknown owner`]),
      ...(parseToolName(tool.name) === null ? [`${label}: invalid name`] : []),
      ...(isCategory(tool.category) ? [] : [`${label}: unknown category`]),
      ...(isCondition(tool.condition) ? [] : [`${label}: unknown condition`]),
      ...(parseToolDescription(tool.description) === null ? [`${label}: invalid description`] : []),
    ];
  };

const checkRequest =
  (plan: SeedPlan) =>
  (request: SeedRequest, index: number): readonly string[] => {
    const label = `requests[${String(index)}]`;
    const tool = plan.tools[request.toolIndex];
    const range = parseDateRange(request);
    return [
      ...(tool === undefined ? [`${label}: unknown tool`] : []),
      ...(isIndexOf(request.borrowerIndex, plan.users) ? [] : [`${label}: unknown borrower`]),
      ...(tool?.ownerIndex === request.borrowerIndex ? [`${label}: owner cannot borrow`] : []),
      ...(range === null || range.endDate < range.startDate ? [`${label}: invalid dates`] : []),
    ];
  };

const countBy = (keys: readonly string[]): readonly string[] =>
  keys.filter((key, index) => keys.indexOf(key) !== index);

/**
 * Problems that would break the app's invariants if the plan were inserted: unknown references,
 * invalid fields, self-borrowing, more than one approved loan per tool (approved loans never
 * overlap) and more than one open request per borrower per tool.
 */
export const checkSeedPlan = (plan: SeedPlan): readonly string[] => {
  const emails = plan.users.map(({ email }) => parseEmail(email) ?? email);
  const approvedTools = plan.requests
    .filter(({ status }) => status === 'approved')
    .map(({ toolIndex }) => String(toolIndex));
  const openPairs = plan.requests
    .filter(({ status }) => OPEN_STATUSES.has(status))
    .map(({ toolIndex, borrowerIndex }) => `${String(toolIndex)}:${String(borrowerIndex)}`);
  return [
    ...(plan.users.length > SEED_LIMITS.users ? ['too many users'] : []),
    ...(plan.tools.length > SEED_LIMITS.tools ? ['too many tools'] : []),
    ...(plan.requests.length > SEED_LIMITS.requests ? ['too many requests'] : []),
    ...plan.users.flatMap(checkUser),
    ...countBy(emails).map((email) => `duplicate email ${email}`),
    ...plan.tools.flatMap(checkTool(plan)),
    ...plan.requests.flatMap(checkRequest(plan)),
    ...countBy(approvedTools).map((tool) => `tools[${tool}]: more than one approved loan`),
    ...countBy(openPairs).map((pair) => `requests ${pair}: more than one open request`),
  ];
};
