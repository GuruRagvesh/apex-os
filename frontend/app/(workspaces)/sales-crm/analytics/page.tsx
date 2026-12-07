// Route adapter only. /sales-crm/analytics is the Analytics and Reports catalogue (2026-12-07); an old `?view=` link moves to the
// matching analytics page from inside the component.
import { AnalyticsCatalogue } from '@apex/sales-crm-dashboard';

export default function SalesCrmAnalyticsPage() {
  return <AnalyticsCatalogue />;
}
