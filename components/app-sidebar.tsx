'use client';

import type { ComponentProps } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from 'convex/react';
import { HandshakeIcon } from 'lucide-react';
import { api } from '@/convex/_generated/api';
import { isAdminRole } from '@/convex/model/users';
import { ADMIN_NAV, APP_NAV, isInSection } from '@/components/app-nav';
import { NavUser } from '@/components/nav-user';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar';

/** Signed-in navigation (shadcn dashboard-01): home link, sections, and the account menu. */
export const AppSidebar = (props: ComponentProps<typeof Sidebar>) => {
  const pathname = usePathname();
  const current = useQuery(api.users.getCurrent);
  const isAdmin = current !== undefined && isAdminRole(current.role);
  const nav = isAdmin ? [...APP_NAV, ...ADMIN_NAV] : APP_NAV;
  return (
    <Sidebar {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild className="data-[slot=sidebar-menu-button]:p-1.5!">
              <Link href="/">
                <HandshakeIcon className="size-5!" aria-hidden />
                <span className="text-base font-semibold">LendLoop</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {nav.map(({ href, label, icon: Icon }) => {
                const isCurrent = isInSection(pathname, href);
                return (
                  <SidebarMenuItem key={href}>
                    <SidebarMenuButton asChild isActive={isCurrent}>
                      <Link href={href} aria-current={isCurrent ? 'page' : undefined}>
                        <Icon />
                        <span>{label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <NavUser />
      </SidebarFooter>
    </Sidebar>
  );
};
