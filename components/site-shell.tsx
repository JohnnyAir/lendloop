import type { ReactNode } from 'react';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';

/** The public frame: site header, page content, footer. The signed-in area has its own shell. */
export const SiteShell = ({ children }: Readonly<{ children: ReactNode }>) => (
  <>
    <SiteHeader />
    <main className="flex flex-1 flex-col">{children}</main>
    <SiteFooter />
  </>
);
