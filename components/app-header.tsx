'use client';

import { usePathname } from 'next/navigation';
import { toSectionLabel } from '@/components/app-nav';
import { ThemeToggle } from '@/components/theme-toggle';
import { Separator } from '@/components/ui/separator';
import { SidebarTrigger } from '@/components/ui/sidebar';

/**
 * The bar at the top of the signed-in inset (shadcn dashboard-01): the sidebar toggle, the
 * current section and the theme menu. Pages keep their own h1, so the section is plain text.
 */
export const AppHeader = () => {
  const section = toSectionLabel(usePathname());
  return (
    <header className="flex h-(--header-height) shrink-0 items-center gap-2 border-b">
      <div className="flex w-full items-center gap-1 px-4 lg:gap-2 lg:px-6">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="mx-2 data-[orientation=vertical]:h-4" />
        {section === undefined ? null : <p className="text-base font-medium">{section}</p>}
        <div className="ml-auto">
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
};
