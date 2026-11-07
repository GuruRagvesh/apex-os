// Route adapter only. The screen reads the client id from the route and lives in the Sales CRM Clients component.
// Browser route: /sales-crm/clients/:id
import { ClientDetail } from '@apex/sales-crm-clients';

export default function SalesCrmClientDetailPage() {
  return <ClientDetail />;
}
