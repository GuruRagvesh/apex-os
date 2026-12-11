'use client';
// Analytics -> Work and Productivity -> Tickets. The shell (WpShell, in the
// area's layout) checks access and the switch; this renders the tab.
import { TicketsTab } from '@/components/work-analytics/tickets/tickets-tab';

export default function TicketsPage() {
  return <TicketsTab />;
}
