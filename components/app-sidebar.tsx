'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { HammerIcon, InboxIcon, LayoutDashboardIcon, PackageIcon, SendIcon } from 'lucide-react';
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

/** Signed-in navigation. Sits below the site header, which stays on top. */
export const AppSidebar = () => {
  const pathname = usePathname();
  return (
    <Sidebar className="top-14 h-[calc(100svh-3.5rem)]">
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>LendLoop</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {APP_NAV.map(({ href, label, icon: Icon }) => (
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
