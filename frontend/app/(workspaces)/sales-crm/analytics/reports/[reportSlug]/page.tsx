// Route adapter only: /sales-crm/analytics/reports/<reportSlug>, one of the 13 catalogue reports; anything else is a 404.
import { notFound } from 'next/navigation';
import { ReportPage, isReportSlug } from '@apex/sales-crm-dashboard';

export default async function SalesCrmReportPage({ params }: { params: Promise<{ reportSlug: string }> }) {
  const { reportSlug } = await params;
  if (!isReportSlug(reportSlug)) notFound();
  return <ReportPage slug={reportSlug} />;
}
