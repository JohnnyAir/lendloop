import Link from 'next/link';
import { Show, UserButton } from '@clerk/nextjs';
import { APP_HOME } from '@/components/app-nav';
import { Button } from '@/components/ui/button';

/** Header account controls: sign in when signed out; app link and user menu when signed in. */
export const AuthActions = () => (
  <>
    <Show when="signed-out">
      <Button asChild size="sm">
        <Link href="/sign-in">Sign in</Link>
      </Button>
    </Show>
    <Show when="signed-in">
      <Button asChild size="sm" variant="ghost">
        <Link href={APP_HOME}>Browse tools</Link>
      </Button>
      <UserButton />
    </Show>
  </>
);
