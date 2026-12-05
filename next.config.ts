import type { NextConfig } from 'next';
import { staticSecurityHeaders } from './lib/security-headers.ts';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // This repository keeps its own agent instructions in AGENTS.md.
  agentRules: false,
  headers: () =>
    Promise.resolve([
      {
        source: '/:path*',
        headers: [
          ...staticSecurityHeaders({ isProduction: process.env.NODE_ENV === 'production' }),
        ],
      },
    ]),
};

export default nextConfig;
