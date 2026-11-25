// Route adapter only. The screen reads the trainer id from the route and lives in the Sales CRM Trainers component.
// Browser route: /sales-crm/trainers/:id
import { TrainerDetail } from '@apex/sales-crm-trainers';

export default function SalesCrmTrainerDetailPage() {
  return <TrainerDetail />;
}
