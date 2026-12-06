'use client';

import { useState } from 'react';
import { useClerk, useUser } from '@clerk/nextjs';
import { EllipsisVerticalIcon, LogOutIcon, UserCircleIcon } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar';
import { Skeleton } from '@/components/ui/skeleton';

type SignOutStatus = 'idle' | 'failed';

type Identity = Readonly<{ name: string; email: string | undefined; imageUrl: string }>;

const UserIdentity = ({ name, email, imageUrl }: Identity) => (
  <>
    <Avatar className="rounded-lg">
      <AvatarImage src={imageUrl} alt="" />
      <AvatarFallback className="rounded-lg">{name.charAt(0).toUpperCase()}</AvatarFallback>
    </Avatar>
    <div className="grid flex-1 text-left text-sm leading-tight">
      <span className="truncate font-medium">{name}</span>
      {email === undefined ? null : (
        <span className="truncate text-xs text-muted-foreground">{email}</span>
      )}
    </div>
  </>
);

/**
 * The signed-in user at the foot of the sidebar (shadcn dashboard-01), with Clerk's account
 * page and sign-out. Shows only the caller's own Clerk profile; a failed sign-out is reported.
 */
export const NavUser = () => {
  const { isMobile } = useSidebar();
  const { user } = useUser();
  const { openUserProfile, signOut } = useClerk();
  const [signOutStatus, setSignOutStatus] = useState<SignOutStatus>('idle');

  if (user === undefined) {
    return <Skeleton className="h-12 w-full rounded-lg" aria-label="Loading account" />;
  }
  // Signed out: only for a moment while signing out, as proxy.ts and the gate guard /app.
  if (user === null) return null;

  const identity: Identity = {
    name: user.fullName ?? user.firstName ?? 'Neighbour',
    email: user.primaryEmailAddress?.emailAddress,
    imageUrl: user.imageUrl,
  };

  const startSignOut = () => {
    setSignOutStatus('idle');
    signOut({ redirectUrl: '/' }).catch(() => {
      setSignOutStatus('failed');
    });
  };

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              aria-label="Account menu"
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            >
              <UserIdentity {...identity} />
              <EllipsisVerticalIcon className="ml-auto size-4" aria-hidden />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
            side={isMobile ? 'bottom' : 'right'}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuLabel className="p-0 font-normal">
              <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                <UserIdentity {...identity} />
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                openUserProfile();
              }}
            >
              <UserCircleIcon aria-hidden />
              Account
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={startSignOut}>
              <LogOutIcon aria-hidden />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {signOutStatus === 'failed' && (
          <p role="alert" className="px-2 pt-1 text-xs text-destructive">
            Could not sign out. Please try again.
          </p>
        )}
      </SidebarMenuItem>
    </SidebarMenu>
  );
};
