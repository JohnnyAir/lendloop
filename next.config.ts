import type { NextConfig } from 'next';
import {
  buildStaticSecurityHeaders,
  FALLBACK_CONTENT_SECURITY_POLICY,
  STATIC_IMAGE_SOURCES,
  toEnvironment,
} from './lib/security-headers.ts';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // This repository keeps its own agent instructions in AGENTS.md.
  agentRules: false,
  headers: () =>
    Promise.resolve([
      {
        source: '/:path*',
        headers: [
          ...buildStaticSecurityHeaders({ environment: toEnvironment(process.env.NODE_ENV) }),
        ],
      },
      // Pages get their nonce policy from proxy.ts; it must not be combined with this one.
      ...STATIC_IMAGE_SOURCES.map((source) => ({
        source,
        headers: [{ key: 'Content-Security-Policy', value: FALLBACK_CONTENT_SECURITY_POLICY }],
      })),
    ]),
};

export default nextConfig;
