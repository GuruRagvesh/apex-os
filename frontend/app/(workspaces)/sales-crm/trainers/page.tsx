// Route adapter only. The screen lives in the Sales CRM Trainers component and is imported through its public entry
// point. Browser route: /sales-crm/trainers. Access is decided by the parent layout and by the typed action
// `trainers.view` inside the screen; the backend authorizes every request again.
import { TrainerList } from '@apex/sales-crm-trainers';

export default function SalesCrmTrainersPage() {
  return <TrainerList />;
}
