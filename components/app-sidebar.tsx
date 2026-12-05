'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from 'convex/react';
import {
  HammerIcon,
  InboxIcon,
  LayoutDashboardIcon,
  PackageIcon,
  SendIcon,
  ShieldIcon,
} from 'lucide-react';
import { api } from '@/convex/_generated/api';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar';

/** The signed-in sections, in the order the sidebar lists them. */
const APP_NAV = [
  { href: '/app', label: 'Dashboard', icon: LayoutDashboardIcon },
  { href: '/app/tools', label: 'Browse tools', icon: HammerIcon },
  { href: '/app/listings', label: 'My listings', icon: PackageIcon },
  { href: '/app/requests', label: 'My requests', icon: SendIcon },
  { href: '/app/incoming', label: 'Incoming requests', icon: InboxIcon },
] as const;

/** Shown only to admins. Hiding it is a courtesy: every admin function checks the role. */
const ADMIN_NAV = [{ href: '/app/admin', label: 'Admin', icon: ShieldIcon }] as const;

/** Signed-in navigation. Sits below the site header, which stays on top. */
export const AppSidebar = () => {
  const pathname = usePathname();
  const isAdmin = useQuery(api.users.getCurrent)?.role === 'admin';
  const nav = isAdmin ? [...APP_NAV, ...ADMIN_NAV] : APP_NAV;
  return (
    <Sidebar className="top-14 h-[calc(100svh-3.5rem)]">
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>LendLoop</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {nav.map(({ href, label, icon: Icon }) => (
                <SidebarMenuItem key={href}>
                  <SidebarMenuButton asChild isActive={pathname === href}>
                    <Link href={href} aria-current={pathname === href ? 'page' : undefined}>
                      <Icon />
                      <span>{label}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
};
