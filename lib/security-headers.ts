/**
 * Security headers for every response. Pure builders: `proxy.ts` supplies the per-request
 * nonce, and `next.config.ts` applies the static set.
 */

type HeaderEntry = Readonly<{ key: string; value: string }>;

/** The runtime the headers are built for. */
export type Environment = 'development' | 'production';

/** Maps `NODE_ENV` to an Environment. Unknown values (such as `test`) count as production. */
export const toEnvironment = (nodeEnv: string | undefined): Environment =>
  nodeEnv === 'development' ? 'development' : 'production';

export type CspInput = Readonly<{
  nonce: string;
  environment: Environment;
  /** `NEXT_PUBLIC_CONVEX_URL`; when missing or invalid, Convex connections are not allowed. */
  convexUrl: string | undefined;
  /** `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`; the Clerk Frontend API origin is derived from it. */
  clerkPublishableKey: string | undefined;
}>;

const CLOUDFLARE_CHALLENGES = 'https://challenges.cloudflare.com';
const CLERK_IMAGES = 'https://img.clerk.com';
const PUBLISHABLE_KEY_PATTERN = /^pk_(test|live)_([A-Za-z0-9+/=_-]+)$/;
const HOSTNAME_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** The origin of an http(s) URL, or null when the value is missing or not an http(s) URL. */
export const toHttpOrigin = (value: string | undefined): string | null => {
  if (value === undefined || !URL.canParse(value)) return null;
  const { protocol, origin } = new URL(value);
  return protocol === 'https:' || protocol === 'http:' ? origin : null;
};

/** The WebSocket origin that pairs with an http(s) origin (`https:` → `wss:`). */
const toWebSocketOrigin = (httpOrigin: string): string => httpOrigin.replace(/^http/, 'ws');

/**
 * The Clerk Frontend API origin encoded in a publishable key
 * (`pk_<env>_` + base64 of `<host>$`), or null when the key is malformed.
 */
export const toClerkFrontendApiOrigin = (publishableKey: string | undefined): string | null => {
  const encoded = PUBLISHABLE_KEY_PATTERN.exec(publishableKey ?? '')?.[2];
  if (encoded === undefined) return null;
  const decoded = Buffer.from(encoded, 'base64').toString('utf8');
  const host = decoded.endsWith('$') ? decoded.slice(0, -1) : '';
  return HOSTNAME_PATTERN.test(host) ? `https://${host}` : null;
};

const presentSources = (...sources: readonly (string | null | false)[]): readonly string[] =>
  sources.filter((source): source is string => typeof source === 'string');

/**
 * A nonce-based Content Security Policy that allows only this origin, Clerk and Convex.
 * "Clerk" includes the two hosts its components load from: Cloudflare Turnstile (bot
 * protection) and img.clerk.com (avatars). Inline styles are allowed because Clerk and Radix
 * set style attributes at runtime; scripts always need the nonce.
 */
export const buildContentSecurityPolicy = ({
  nonce,
  environment,
  convexUrl,
  clerkPublishableKey,
}: CspInput): string => {
  const isDevelopment = environment === 'development';
  const convex = toHttpOrigin(convexUrl);
  const clerk = toClerkFrontendApiOrigin(clerkPublishableKey);
  const directives: readonly (readonly [string, readonly string[]])[] = [
    ['default-src', ["'self'"]],
    [
      'script-src',
      presentSources(
        "'self'",
        `'nonce-${nonce}'`,
        "'strict-dynamic'",
        clerk,
        CLOUDFLARE_CHALLENGES,
        // React needs eval in development only, to rebuild server error stacks.
        isDevelopment && "'unsafe-eval'",
      ),
    ],
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', ["'self'", 'blob:', 'data:', CLERK_IMAGES]],
    ['font-src', ["'self'"]],
    [
      'connect-src',
      presentSources("'self'", convex, convex !== null && toWebSocketOrigin(convex), clerk),
    ],
    ['frame-src', [CLOUDFLARE_CHALLENGES]],
    ['worker-src', ["'self'", 'blob:']],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['frame-ancestors', ["'none'"]],
    ...(isDevelopment ? [] : [['upgrade-insecure-requests', []] as const]),
  ];
  return directives
    .map(([name, sources]) => [name, ...sources].join(' '))
    .join('; ')
    .concat(';');
};

/** A fresh, unguessable nonce for one response. */
export const createNonce = (): string =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64');

/**
 * A strict policy for the static images the proxy skips. An SVG opened directly is a
 * document that could run script, so it gets no script source at all.
 */
export const FALLBACK_CONTENT_SECURITY_POLICY =
  "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox;";

/** Image extensions the proxy skips. proxy.ts repeats them, because its matcher must be a literal. */
export const STATIC_IMAGE_EXTENSIONS = ['svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico'] as const;

/** next.config `source` patterns for the static images the proxy skips. */
export const STATIC_IMAGE_SOURCES: readonly string[] = STATIC_IMAGE_EXTENSIONS.map(
  (extension) => `/:path*.${extension}`,
);

/** Headers that do not change per request. HSTS is sent only in production. */
export const buildStaticSecurityHeaders = ({
  environment,
}: Readonly<{ environment: Environment }>): readonly HeaderEntry[] => [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
  },
  ...(environment === 'production'
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]
    : []),
];
