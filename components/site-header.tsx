import type { ReactNode } from 'react';
import Link from 'next/link';
import { HandshakeIcon } from 'lucide-react';
import { ThemeToggle } from '@/components/theme-toggle';

type SiteHeaderProps = Readonly<{
  /** Account controls for the right-hand side, such as a sign-in button or user menu. */
  actions?: ReactNode;
}>;

/** The top bar on every page: the LendLoop home link, the theme menu and account actions. */
export const SiteHeader = ({ actions }: SiteHeaderProps) => (
  <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
    <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-4 px-4 sm:px-6">
      <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
        <HandshakeIcon className="size-5" aria-hidden />
        LendLoop
      </Link>
      <div className="ml-auto flex items-center gap-2">
        <ThemeToggle />
        {actions}
      </div>
    </div>
  </header>
);
