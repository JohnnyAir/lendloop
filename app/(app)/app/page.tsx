import { redirect } from 'next/navigation';
import { APP_HOME } from '@/components/app-nav';

// There is no dashboard yet. /app stays a working entry point (bookmarks, old links) and lands
// on the first section.
const AppIndexPage = () => redirect(APP_HOME);

export default AppIndexPage;
