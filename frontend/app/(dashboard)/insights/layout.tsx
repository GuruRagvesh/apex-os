// Insights layout: the Night Blue page surface with the insights-only
// dashboard switcher beside every insights page.
import type { ReactNode } from 'react';
import { InsightsShell } from '@/components/insights/insights-shell';

export default function InsightsLayout({ children }: { children: ReactNode }) {
  return <InsightsShell>{children}</InsightsShell>;
}
