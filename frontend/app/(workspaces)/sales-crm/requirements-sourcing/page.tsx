// Route adapter only. The screens live in the Sales CRM Requirements component and are imported through its public entry
// point. Browser routes: /sales-crm/requirements-sourcing (the sourcing queue) and ?view=fulfilled (the fulfilled list).
// Access is decided by the parent layout and by the typed actions inside the screens; the backend authorizes every request again.
import { RequirementsHub } from '@apex/sales-crm-requirements';

export default function SalesCrmRequirementsSourcingPage() {
  return <RequirementsHub />;
}
