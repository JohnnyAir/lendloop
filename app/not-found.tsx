import Link from 'next/link';
import { SiteShell } from '@/components/site-shell';
import { StatusMessage } from '@/components/status-message';
import { Button } from '@/components/ui/button';

const NotFound = () => (
  <SiteShell>
    <StatusMessage
      title="Page not found"
      description="The page you are looking for does not exist or is no longer available."
      action={
        <Button asChild variant="outline">
          <Link href="/">Back to LendLoop</Link>
        </Button>
      }
    />
  </SiteShell>
);

export default NotFound;
