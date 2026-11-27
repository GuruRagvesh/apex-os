// Route adapter only. /sales-crm/analytics was retired on 2026-11-25: Analytics is now part of the Dashboard, so the old address
// redirects to the matching Dashboard section.
import { AnalyticsRedirect } from '@apex/sales-crm-dashboard';

export default function SalesCrmAnalyticsPage() {
  return <AnalyticsRedirect />;
}
