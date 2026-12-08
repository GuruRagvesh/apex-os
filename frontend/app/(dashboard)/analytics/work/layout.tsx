// Analytics -> Work and Productivity: the shell (breadcrumb, title, tab switch) around every tab.
import type { ReactNode } from 'react';
import { WpShell } from '@/components/work-analytics/work-shell';

export default function WorkAndProductivityLayout({ children }: { children: ReactNode }) {
  return <WpShell>{children}</WpShell>;
}
