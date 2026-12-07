// Analytics -> HR Management: the shell (breadcrumb, title, tab switch) around every tab.
import type { ReactNode } from 'react';
import { HrShell } from '@/components/hr-management/hr-shell';

export default function HrManagementLayout({ children }: { children: ReactNode }) {
  return <HrShell>{children}</HrShell>;
}
