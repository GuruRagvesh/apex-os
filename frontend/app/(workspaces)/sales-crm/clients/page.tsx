// Route adapter only. The screen lives in the Sales CRM Clients component and is imported through its public entry
// point. Browser route: /sales-crm/clients. Access is decided by the parent layout and by the typed action
// `clients.view` inside the screen; the backend authorizes every request again.
import { ClientList } from '@apex/sales-crm-clients';

export default function SalesCrmClientsPage() {
  return <ClientList />;
}
