import Link from 'next/link';
import { Show } from '@clerk/nextjs';
import { APP_HOME } from '@/components/app-nav';
import { Button } from '@/components/ui/button';

/** The hero's call to action: sign in when signed out, the app when signed in. */
export const HeroActions = () => (
  <>
    <Show when="signed-out">
      <Button asChild size="lg">
        <Link href="/sign-in">Sign in to lend or borrow</Link>
      </Button>
    </Show>
    <Show when="signed-in">
      <Button asChild size="lg">
        <Link href={APP_HOME}>Browse tools</Link>
      </Button>
    </Show>
  </>
);
