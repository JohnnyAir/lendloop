import type { RequestState, RequestStatus } from './requests.ts';
import {
  countLoanDays,
  DAY_MS,
  LOAN_MAX_DAYS,
  parseDateRange,
  toUtcMs,
  type IsoDate,
} from './time.ts';
import { parseEmail, parseFirstName } from './users.ts';
import {
  parseToolDescription,
  parseToolName,
  type Category,
  type Condition,
} from './validators.ts';

/** Development seed data never uses a routable address: `.test` is reserved (RFC 2606). */
export const SEED_EMAIL_DOMAIN = 'example.test';

/** Seeded users cannot sign in: their token identifiers are not issued by Clerk. */
export const SEED_TOKEN_PREFIX = 'seed|';

export const SEED_LIMITS = { users: 200, tools: 1000, requests: 1000 } as const;

export const SEED_REQUEST_STATUSES = [
  'pending',
  'approved',
  'declined',
  'returned',
] as const satisfies readonly RequestStatus[];

export type SeedRequestStatus = (typeof SEED_REQUEST_STATUSES)[number];

export type SeedUser = Readonly<{ firstName: string; email: string }>;

export type SeedTool = Readonly<{
  ownerIndex: number;
  name: string;
  category: Category;
  condition: Condition;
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
    ...(parsed?.endsWith(`@${SEED_EMAIL_DOMAIN}`) === true
      ? []
      : [`users[${String(index)}]: email must be an @${SEED_EMAIL_DOMAIN} address`]),
  ];
};

const checkTool =
  (plan: SeedPlan) =>
  (tool: SeedTool, index: number): readonly string[] => {
    const label = `tools[${String(index)}]`;
    return [
      ...(isIndexOf(tool.ownerIndex, plan.users) ? [] : [`${label}: unknown owner`]),
      ...(parseToolName(tool.name) === null ? [`${label}: invalid name`] : []),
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
      ...(range === null || range.endDate < range.startDate || countLoanDays(range) > LOAN_MAX_DAYS
        ? [`${label}: invalid dates`]
        : []),
    ];
  };

/** Positions of keys that already appeared earlier in the list. */
const findDuplicates = (keys: readonly string[]): readonly number[] =>
  keys.flatMap((key, index) => (keys.indexOf(key) === index ? [] : [index]));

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
  const approvedToolAt = (index: number) => approvedTools[index] ?? '?';
  const openPairs = plan.requests
    .filter(({ status }) => OPEN_STATUSES.has(status))
    .map(({ toolIndex, borrowerIndex }) => `${String(toolIndex)}:${String(borrowerIndex)}`);
  const openPairAt = (index: number) => openPairs[index] ?? '?';
  return [
    ...(plan.users.length > SEED_LIMITS.users ? ['too many users'] : []),
    ...(plan.tools.length > SEED_LIMITS.tools ? ['too many tools'] : []),
    ...(plan.requests.length > SEED_LIMITS.requests ? ['too many requests'] : []),
    ...plan.users.flatMap(checkUser),
    ...findDuplicates(emails).map((index) => `users[${String(index)}]: duplicate email`),
    ...plan.tools.flatMap(checkTool(plan)),
    ...plan.requests.flatMap(checkRequest(plan)),
    ...findDuplicates(approvedTools).map(
      (index) => `tools[${approvedToolAt(index)}]: more than one approved loan`,
    ),
    ...findDuplicates(openPairs).map(
      (index) => `requests ${openPairAt(index)}: more than one open request`,
    ),
  ];
};

/** The token identifier of a seeded user. Clerk never issues one with this prefix. */
export const toSeedTokenIdentifier = (email: string): string =>
  `${SEED_TOKEN_PREFIX}${parseEmail(email) ?? email}`;

/**
 * The stored state of a seeded request, with timestamps the app could have produced: a loan
 * approved two days before it starts and returned the day after it ends, never later than `now`.
 */
export const toSeedState = (
  {
    status,
    startDate,
    endDate,
  }: Readonly<{
    status: SeedRequestStatus;
    startDate: IsoDate;
    endDate: IsoDate;
  }>,
  now: number,
): RequestState => {
  const approvedAt = Math.min(toUtcMs(startDate) - 2 * DAY_MS, now);
  switch (status) {
    case 'pending':
      return { status };
    case 'approved':
      return { status, approvedAt };
    case 'declined':
      return { status, declinedAt: now, reason: 'owner' };
    case 'returned':
      return { status, approvedAt, returnedAt: Math.min(toUtcMs(endDate) + DAY_MS, now) };
  }
};
