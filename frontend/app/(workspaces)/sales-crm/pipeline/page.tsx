// Route adapter only. /sales-crm/pipeline was the standalone CRM's landing; it redirects to the fulfilled requirements
// view (or the first page the person can open). The component is imported by its exact public subpath so this route stays small.
import PipelineRedirect from '@apex/sales-crm-shell/components/PipelineRedirect';

export default function SalesCrmPipelinePage() {
  return <PipelineRedirect />;
}
