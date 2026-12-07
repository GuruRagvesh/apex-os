'use client';

// The retired `/sales-crm/analytics` page (2026-11-25). Its experience is the unified Dashboard, so old links and bookmarks land on the
// matching section. Only safe, well-formed values carry over (a legacy view name and a valid From / To pair for people with the filter
// bar); everything else is dropped. The Dashboard then opens the first allowed section if this one is not, and the server checks again.
import { useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useSalesCrmAccess } from '@apex/sales-crm-shared/api';
import { dashboardAccess } from '../lib/dashboard-access';
import { legacyAnalyticsTarget } from '../lib/dashboard-url';

export default function AnalyticsRedirect() {
  const router = useRouter();
  const params = useSearchParams();
  const entitlement = useSalesCrmAccess((state) => state.entitlement);
  const target = legacyAnalyticsTarget(params, dashboardAccess(entitlement));

  useEffect(() => {
    router.replace(target);
  }, [router, target]);

  return (
    <div role="status" aria-live="polite" className="p-6 text-sm">
      Analytics is now part of the Dashboard. Opening it…
    </div>
  );
}
