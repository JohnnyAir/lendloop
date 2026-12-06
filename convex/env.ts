/**
 * The one place Convex functions read environment variables. Every reader fails closed: a
 * missing or invalid value throws an error that names the variable and never includes a value.
 */

/** Every variable the deployment needs. `npm run env:convex` checks a deployment against it. */
export const REQUIRED_ENV_NAMES = [
  'CLERK_JWT_ISSUER_DOMAIN',
  'N8N_REQUEST_WEBHOOK_URL',
  'N8N_WEBHOOK_SECRET',
  'CONVEX_WEBHOOK_SECRET',
] as const;

/** Variables a deployment may leave unset. */
export const OPTIONAL_ENV_NAMES = ['LENDLOOP_SEED_ENABLED'] as const;

export type EnvName = (typeof REQUIRED_ENV_NAMES)[number] | (typeof OPTIONAL_ENV_NAMES)[number];

/** The HMAC secrets Convex shares with n8n. */
export const SECRET_ENV_NAMES = [
  'N8N_WEBHOOK_SECRET',
  'CONVEX_WEBHOOK_SECRET',
] as const satisfies readonly EnvName[];

type SecretName = (typeof SECRET_ENV_NAMES)[number];

export type EnvSource = Readonly<Record<string, string | undefined>>;

/** Shortest accepted HMAC secret: 32 bytes of entropy, written as 64 hex characters. */
export const MIN_SECRET_LENGTH = 64;

const LOCAL_HOSTNAMES: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

const fail = (name: EnvName, problem: string): never => {
  throw new Error(`Environment variable ${name} ${problem}.`);
};

/** A required, non-blank variable, trimmed. */
export const readEnv = (name: EnvName, source: EnvSource = process.env): string => {
  const value = source[name]?.trim() ?? '';
  return value === '' ? fail(name, 'is not set') : value;
};

/** A shared HMAC secret, which must be long enough to resist guessing. */
export const readSecret = (name: SecretName, source: EnvSource = process.env): string => {
  const value = readEnv(name, source);
  return value.length < MIN_SECRET_LENGTH
    ? fail(name, `must be at least ${String(MIN_SECRET_LENGTH)} characters`)
    : value;
};

/**
 * True for hosts that only exist on a developer's machine: loopback, or a single-label name
 * such as a Docker Compose service (`n8n`), which public DNS never resolves. IP literals
 * other than loopback are never local: an IPv6 address has no dots either.
 */
const isLocalHostname = (hostname: string): boolean =>
  LOCAL_HOSTNAMES.has(hostname) || (!hostname.startsWith('[') && !hostname.includes('.'));

/** The n8n webhook URL. Plain `http` is accepted only for a local host. */
export const readWebhookUrl = (source: EnvSource = process.env): URL => {
  const name = 'N8N_REQUEST_WEBHOOK_URL';
  const value = readEnv(name, source);
  if (!URL.canParse(value)) return fail(name, 'is not a valid URL');
  const url = new URL(value);
  if (url.username !== '' || url.password !== '') return fail(name, 'must not contain credentials');
  if (url.protocol === 'https:') return url;
  return url.protocol === 'http:' && isLocalHostname(url.hostname)
    ? url
    : fail(name, 'must use https outside local development');
};

/**
 * True only when the deployment opted in to development seed data with
 * `LENDLOOP_SEED_ENABLED=true`. Unset or any other value means no.
 */
export const isSeedEnabled = (source: EnvSource = process.env): boolean =>
  source.LENDLOOP_SEED_ENABLED?.trim() === 'true';
