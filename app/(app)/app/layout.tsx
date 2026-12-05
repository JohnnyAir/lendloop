import type { ReactNode } from 'react';
import { AppSidebar } from '@/components/app-sidebar';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { CurrentUserGate } from '@/features/account/current-user-gate';

// proxy.ts already redirects signed-out visitors; data access is authorized in Convex.
const SignedInLayout = ({ children }: Readonly<{ children: ReactNode }>) => (
  <CurrentUserGate>
    <SidebarProvider className="min-h-[calc(100svh-3.5rem)]">
      <AppSidebar />
      <SidebarInset>
        <div className="px-4 pt-4 md:hidden">
          <SidebarTrigger aria-label="Open navigation" />
        </div>
        {children}
      </SidebarInset>
    </SidebarProvider>
  </CurrentUserGate>
);

export default SignedInLayout;
