// Route adapter only. The Deals page lives in @apex/sales-crm-deals (WP-14); this file adds no logic.
import { DealsPage } from '@apex/sales-crm-deals';

export default function SalesCrmDealsPage() {
  return <DealsPage />;
}
