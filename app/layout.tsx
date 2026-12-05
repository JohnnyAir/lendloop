import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { headers } from 'next/headers';
import { ClerkProvider } from '@clerk/nextjs';
import { GeistMono } from 'geist/font/mono';
import { GeistSans } from 'geist/font/sans';
import { ConvexClientProvider } from '@/components/convex-client-provider';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { ThemeProvider } from '@/components/theme-provider';
import { cn } from '@/lib/utils';
import { readPublicConvexUrl } from '@/lib/public-env';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'LendLoop', template: '%s · LendLoop' },
  description: "Borrow what you need. Lend what you don't. A neighbourhood tool-lending board.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0a0a0a' },
  ],
};

const RootLayout = async ({ children }: Readonly<{ children: ReactNode }>) => {
  // Set by proxy.ts. Reading it also keeps every page dynamic, which a per-request nonce needs.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={cn(
          GeistSans.variable,
          GeistMono.variable,
          'flex min-h-svh flex-col font-sans antialiased',
        )}
      >
        <ClerkProvider
          nonce={nonce}
          signInUrl="/sign-in"
          signUpUrl="/sign-up"
          signInFallbackRedirectUrl="/app"
          signUpFallbackRedirectUrl="/app"
          telemetry={false}
        >
          <ConvexClientProvider convexUrl={readPublicConvexUrl(process.env.NEXT_PUBLIC_CONVEX_URL)}>
            <ThemeProvider nonce={nonce}>
              <SiteHeader />
              <main className="flex flex-1 flex-col">{children}</main>
              <SiteFooter />
            </ThemeProvider>
          </ConvexClientProvider>
        </ClerkProvider>
      </body>
    </html>
  );
};

export default RootLayout;
