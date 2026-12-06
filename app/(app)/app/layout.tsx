import type { CSSProperties, ReactNode } from 'react';
import { AppHeader } from '@/components/app-header';
import { AppSidebar } from '@/components/app-sidebar';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import { CurrentUserGate } from '@/features/account/current-user-gate';

// shadcn dashboard-01 proportions: a 18rem sidebar and a 3rem inset header.
const SHELL_SIZES = {
  '--sidebar-width': 'calc(var(--spacing) * 72)',
  '--header-height': 'calc(var(--spacing) * 12)',
} as CSSProperties;

// proxy.ts already redirects signed-out visitors; data access is authorized in Convex.
const SignedInLayout = ({ children }: Readonly<{ children: ReactNode }>) => (
  <CurrentUserGate>
    <SidebarProvider style={SHELL_SIZES}>
      <AppSidebar variant="inset" />
      <SidebarInset>
        <AppHeader />
        <div className="@container/main flex flex-1 flex-col">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  </CurrentUserGate>
);

export default SignedInLayout;
