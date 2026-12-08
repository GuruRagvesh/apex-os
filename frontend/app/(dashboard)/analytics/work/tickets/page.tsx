'use client';
// Analytics -> Work and Productivity -> Tickets. Built in its own PR; until then the server's scope only.
import { BeingBuilt } from '@/components/work-analytics/work-shell';

export default function TicketsPage() {
  return <BeingBuilt tab="tickets" view="analytics" />;
}
