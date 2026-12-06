import type { ReactNode } from 'react';
import { SiteShell } from '@/components/site-shell';

const Layout = ({ children }: Readonly<{ children: ReactNode }>) => (
  <SiteShell>{children}</SiteShell>
);

export default Layout;
