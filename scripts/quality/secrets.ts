/** A named pattern for a credential shape that must never be committed. */
type SecretRule = Readonly<{ id: string; pattern: RegExp }>;

/** A secret-looking match found in a text, without the matched value. */
export type SecretFinding = Readonly<{ rule: string; line: number }>;

/** Marks a line as a reviewed false positive (same convention as detect-secrets). */
export const ALLOW_MARKER = 'pragma: allowlist secret';

export const SECRET_RULES: readonly SecretRule[] = [
  { id: 'private-key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { id: 'aws-access-key', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'clerk-or-stripe-secret-key', pattern: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{20,}/ },
  { id: 'webhook-signing-secret', pattern: /\bwhsec_[A-Za-z0-9+/=]{20,}/ },
  { id: 'slack-token', pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}/ },
  { id: 'slack-webhook', pattern: /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]+/ },
  {
    id: 'discord-webhook',
    pattern: /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+/,
  },
  { id: 'github-token', pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}/ },
  {
    id: 'convex-deploy-key',
    pattern: /\b(?:prod|dev|preview|project):[a-z0-9-]+(?::[a-z0-9-]+)?\|[A-Za-z0-9+/=]{20,}/,
  },
  { id: 'jwt', pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
];

/** `NAME_SECRET = "value"` style assignments; the value is judged by entropy. */
const ASSIGNMENT =
  /\b[A-Za-z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_?KEY|ENCRYPTION_?KEY|SIGNING_?KEY|DEPLOY_?KEY|HMAC)[A-Za-z0-9_]*["'`]?\s*[:=]\s*["'`]?([A-Za-z0-9+/_=.-]{20,})/i;

/** The contents of quoted string literals in code. */
const QUOTED_LITERAL = /"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g;

const MIN_ENTROPY_BITS = 3.5;
/** Shortest random value treated as a credential when no keyword names it. */
const MIN_SECRET_LENGTH = 16;

/** Shannon entropy in bits per character. */
const measureEntropy = (value: string): number => {
  const counts = Array.from(value).reduce<Readonly<Record<string, number>>>(
    (acc, char) => ({ ...acc, [char]: (acc[char] ?? 0) + 1 }),
    {},
  );
  return Object.values(counts)
    .map((count) => count / value.length)
    .reduce((bits, p) => bits - p * Math.log2(p), 0);
};

/** True when a value looks like a real random credential rather than a word or placeholder. */
export const isHighEntropySecret = (value: string): boolean =>
  /[A-Za-z]/.test(value) && /\d/.test(value) && measureEntropy(value) >= MIN_ENTROPY_BITS;

const matchesAssignment = (line: string): boolean => {
  const value = ASSIGNMENT.exec(line)?.[1];
  return value !== undefined && isHighEntropySecret(value);
};

const isLongRandomValue = (value: string): boolean =>
  value.length >= MIN_SECRET_LENGTH && isHighEntropySecret(value);

/** True when code contains a random-looking quoted literal (n8n Code nodes and expressions). */
/**
 * The parts of a URL that can carry a credential: userinfo, path segments and query
 * values. The host is left out: a deployment name like `happy-otter-123` is not a secret.
 */
const toUrlParts = (url: string): readonly string[] => {
  const [authority = '', ...path] = url.replace(/^https?:\/\//, '').split('/');
  const userinfo = authority.includes('@') ? authority.slice(0, authority.lastIndexOf('@')) : '';
  return [userinfo, path.join('/')].flatMap((part) => part.split(/[/?&=#;:]+/));
};

/** Words of free text, with URLs broken into the parts that could hold a credential. */
const toWords = (text: string): readonly string[] =>
  text.split(/\s+/).flatMap((word) => (/^https?:\/\//.test(word) ? toUrlParts(word) : [word]));

const hasRandomWord = (text: string): boolean => toWords(text).some(isLongRandomValue);

/** True when code contains a random-looking value in a quoted literal (n8n Code nodes, expressions). */
export const hasHighEntropyLiteral = (code: string): boolean =>
  Array.from(code.matchAll(QUOTED_LITERAL), ([, ...groups]) => groups.join('')).some(hasRandomWord);

/** True when free text has a known secret shape or a random-looking word or URL part. */
export const hasSecretText = (text: string): boolean =>
  findSecretRules(text).length > 0 || hasRandomWord(text);

/** Rule ids whose pattern matches one line. */
export const findSecretRules = (line: string): readonly string[] => [
  ...SECRET_RULES.filter(({ pattern }) => pattern.test(line)).map(({ id }) => id),
  ...(matchesAssignment(line) ? ['high-entropy-assignment'] : []),
];

/** Every secret-looking line in a text, skipping lines marked with {@link ALLOW_MARKER}. */
export const findSecrets = (text: string): readonly SecretFinding[] =>
  text
    .split('\n')
    .flatMap((content, index) =>
      content.includes(ALLOW_MARKER)
        ? []
        : findSecretRules(content).map((rule) => ({ rule, line: index + 1 })),
    );
