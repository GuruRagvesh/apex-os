'use client';

// Mounted once in the dashboard layout. With analytics.hrManagement on, the URL
// of a retired page (My Team, Analytics, Attendance Console, Inventory
// Management, Insights) opens the matching HR Management tab or view instead.
// Off, unknown or failed: nothing happens and the old page shows as before.
import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { retiredRedirectTarget } from './hr-nav';
import { useHrAccess } from './use-hr-access';

export function RetiredPageRedirect() {
  const pathname = usePathname();
  const router = useRouter();
  const access = useHrAccess().data;
  useEffect(() => {
    const target = retiredRedirectTarget(pathname ?? '', window.location.search, access);
    if (target) router.replace(target);
  }, [pathname, access, router]);
  return null;
}
