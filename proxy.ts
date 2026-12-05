import { NextResponse, type NextRequest } from 'next/server';
import { clerkMiddleware, type ClerkMiddlewareAuth } from '@clerk/nextjs/server';
import { buildContentSecurityPolicy, createNonce, toEnvironment } from '@/lib/security-headers';

const CSP_HEADER = 'Content-Security-Policy';

/** Signed-in routes. Convex still authorizes every read and write behind them. */
export const isProtectedPath = (pathname: string): boolean =>
  pathname === '/app' || pathname.startsWith('/app/');

/**
 * Adds a per-request nonce CSP. Next.js reads the nonce from the request header while
 * rendering, so the policy is set on the forwarded request as well as on the response.
 */
export const withContentSecurityPolicy = (request: NextRequest): NextResponse => {
  const nonce = createNonce();
  const policy = buildContentSecurityPolicy({
    nonce,
    environment: toEnvironment(process.env.NODE_ENV),
    convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL,
    clerkPublishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
  });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set(CSP_HEADER, policy);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set(CSP_HEADER, policy);
  return response;
};

/** Redirects signed-out visitors away from signed-in routes, then sets the CSP. */
export const handleRequest = async (
  auth: Pick<ClerkMiddlewareAuth, 'protect'>,
  request: NextRequest,
): Promise<NextResponse> => {
  if (isProtectedPath(request.nextUrl.pathname)) await auth.protect();
  return withContentSecurityPolicy(request);
};

export const proxy = clerkMiddleware(handleRequest, {
  signInUrl: '/sign-in',
  signUpUrl: '/sign-up',
});

export const config = {
  // Every page, prefetches included. Static images get the fallback policy from next.config.ts.
  matcher: ['/((?!_next/static|_next/image|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
};
