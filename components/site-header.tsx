import Link from 'next/link';
import { HandshakeIcon } from 'lucide-react';
import { AuthActions } from '@/components/auth-actions';
import { ThemeToggle } from '@/components/theme-toggle';

/** The top bar on every page: the LendLoop home link, the theme menu and account controls. */
export const SiteHeader = () => (
  <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
    <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-4 px-4 sm:px-6">
      <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
        <HandshakeIcon className="size-5" aria-hidden />
        LendLoop
      </Link>
      <div className="ml-auto flex items-center gap-2">
        <ThemeToggle />
        <AuthActions />
      </div>
    </div>
  </header>
);
