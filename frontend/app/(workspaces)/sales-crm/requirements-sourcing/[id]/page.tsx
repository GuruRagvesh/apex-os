// Route adapter only. The screen reads the requirement id from the route and lives in the Sales CRM Requirements component.
// Browser route: /sales-crm/requirements-sourcing/:id
import { RequirementDetailPage } from '@apex/sales-crm-requirements';

export default function SalesCrmRequirementDetailPage() {
  return <RequirementDetailPage />;
}
