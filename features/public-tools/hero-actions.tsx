import Link from 'next/link';
import { Show } from '@clerk/nextjs';
import { Button } from '@/components/ui/button';

/** The hero's call to action: sign in when signed out, the dashboard when signed in. */
export const HeroActions = () => (
  <>
    <Show when="signed-out">
      <Button asChild size="lg">
        <Link href="/sign-in">Sign in to lend or borrow</Link>
      </Button>
    </Show>
    <Show when="signed-in">
      <Button asChild size="lg">
        <Link href="/app">Go to dashboard</Link>
      </Button>
    </Show>
  </>
);
