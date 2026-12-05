import type { AuthConfig } from 'convex/server';
import { readEnv } from './env.ts';

// Clerk issues tokens from the "convex" JWT template; Convex verifies them against the issuer.
export default {
  providers: [{ domain: readEnv('CLERK_JWT_ISSUER_DOMAIN'), applicationID: 'convex' }],
} satisfies AuthConfig;
