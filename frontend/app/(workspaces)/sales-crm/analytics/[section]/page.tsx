// Route adapter only: /sales-crm/analytics/{overview,leads-followup,activity,requirements-clients,revenue,trainers}.
// Any other segment is a 404; a section the person may not open shows the forbidden notice inside the page (never a redirect).
import { notFound } from 'next/navigation';
import { AnalyticsSectionPage, isAnalyticsSectionPath } from '@apex/sales-crm-dashboard';

export default async function SalesCrmAnalyticsSectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (!isAnalyticsSectionPath(section)) notFound();
  return <AnalyticsSectionPage section={section} />;
}
