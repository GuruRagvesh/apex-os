import { SalesCrmDashboard } from '@apex/sales-crm-dashboard';
import { WorkdayActionButtons } from '@/components/workday/WorkdayActionButtons';
import { ProductivityTimelineV2Panel } from '@/components/attendance-v2/home/timeline-v2/ProductivityTimelineV2Panel';

// /sales-crm is the main landing page for the workspace — it renders the
// same dashboard as /sales-crm/dashboard (see instruction: "/sales-crm/dashboard
// may either render the same dashboard component or redirect/link to the
// same dashboard UI"). Auth gating and shell chrome live in layout.tsx.
// The Productivity Timeline sits below the reports, scoped by Sales CRM access (21 Dec 2026).
// Meeting and Call (unlocked once the workday is started on the Apex Home page; no timings) replace Share in the hero (19 Dec 2026).
export default function SalesCrmPage() {
  return <SalesCrmDashboard heroActions={<WorkdayActionButtons />} timeline={<ProductivityTimelineV2Panel source="sales-crm" />} />;
}
