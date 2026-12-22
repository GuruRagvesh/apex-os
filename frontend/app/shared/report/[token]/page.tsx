// Route adapter only: /shared/report/<token>, a Sales CRM lead report opened from a share link by anyone, without signing in
// (22 Dec 2026). The server checks the link on every request; this page only draws it.
import type { Metadata } from 'next';
import { SharedReportPage } from '@apex/sales-crm-dashboard';
import { SalesCrmPublicRoot } from '@apex/sales-crm-shell';

export const metadata: Metadata = { title: 'Shared Sales CRM report', robots: { index: false, follow: false } };

export default async function SharedSalesCrmReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <SalesCrmPublicRoot>
      <SharedReportPage token={token} />
    </SalesCrmPublicRoot>
  );
}
