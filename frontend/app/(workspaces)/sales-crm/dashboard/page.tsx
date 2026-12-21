import { SalesCrmDashboard } from '@apex/sales-crm-dashboard';
import { WorkdayActionButtons } from '@/components/workday/WorkdayActionButtons';
import { ProductivityTimelineV2Panel } from '@/components/attendance-v2/home/timeline-v2/ProductivityTimelineV2Panel';

// The Productivity Timeline sits below the reports, scoped by Sales CRM access (21 Dec 2026).
// Meeting and Call (unlocked once the workday is started on the Apex Home page; no timings) replace Share in the hero (19 Dec 2026).
export default function SalesCrmDashboardPage() {
  return <SalesCrmDashboard heroActions={<WorkdayActionButtons />} timeline={<ProductivityTimelineV2Panel source="sales-crm" />} />;
}
