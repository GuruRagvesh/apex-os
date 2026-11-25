// Insights layout: the Insights page (Night Blue hero with one tab per
// dashboard) around every /insights address.
import type { ReactNode } from 'react';
import { InsightsShell } from '@/components/insights/insights-shell';

export default function InsightsLayout({ children }: { children: ReactNode }) {
  return <InsightsShell>{children}</InsightsShell>;
}
