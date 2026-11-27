'use client';

import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Breadcrumb, type BreadcrumbItem } from './breadcrumb';

/**
 * One breadcrumb row above every page, always the same height, so every page title
 * sits in the same spot. Pages normally get their trail from the route; a detail page
 * (a ticket, a department) supplies its own trail with usePageCrumbs().
 */
const ROUTES: Array<[RegExp, BreadcrumbItem[]]> = [
  [/^\/dashboard/, [{ label: 'Home' }]],
  [/^\/tickets\/new/, [{ label: 'Tickets', href: '/tickets' }, { label: 'New ticket' }]],
  [/^\/tickets/, [{ label: 'Tickets' }]],
  [/^\/kanban/, [{ label: 'Kanban board' }]],
  [/^\/projects/, [{ label: 'Projects' }]],
  [/^\/attendance\/admin/, [{ label: 'Attendance console' }]],
  [/^\/attendance\/import/, [{ label: 'Attendance console', href: '/attendance/admin' }, { label: 'Import' }]],
  [/^\/attendance\/payroll/, [{ label: 'Attendance console', href: '/attendance/admin' }, { label: 'Payroll' }]],
  [/^\/attendance\/reviews/, [{ label: 'Attendance console', href: '/attendance/admin' }, { label: 'Reviews' }]],
  [/^\/attendance/, [{ label: 'My attendance' }]],
  [/^\/leave/, [{ label: 'Leave' }]],
  [/^\/team/, [{ label: 'My team' }]],
  [/^\/teams/, [{ label: 'Teams' }]],
  [/^\/analytics/, [{ label: 'Analytics' }]],
  [/^\/reports/, [{ label: 'Reports' }]],
  [/^\/calendar/, [{ label: 'Calendar' }]],
  [/^\/users\/clearance/, [{ label: 'Users & roles', href: '/users' }, { label: 'Clearance' }]],
  [/^\/users\/transfers/, [{ label: 'Users & roles', href: '/users' }, { label: 'Transfers' }]],
  [/^\/users/, [{ label: 'Users & roles' }]],
  [/^\/departments/, [{ label: 'Departments' }]],
  [/^\/assets/, [{ label: 'Inventory management' }]],
  [/^\/asset-forms/, [{ label: 'Asset forms' }]],
  [/^\/admin\/activity/, [{ label: 'Activity log' }]],
  [/^\/admin\/approvals/, [{ label: 'Approvals' }]],
  [/^\/settings/, [{ label: 'Settings' }]],
  [/^\/profile\/resignation/, [{ label: 'Profile', href: '/profile' }, { label: 'Resignation' }]],
  [/^\/profile/, [{ label: 'Profile' }]],
  [/^\/workday-notes/, [{ label: 'Workday notes' }]],
];

const CrumbContext = createContext<{ set: (items: BreadcrumbItem[] | null) => void } | null>(null);

export function PageCrumbProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '';
  const [override, setOverride] = useState<{ path: string; items: BreadcrumbItem[] } | null>(null);
  const value = useMemo(() => ({ set: (items: BreadcrumbItem[] | null) => setOverride(items ? { path: pathname, items } : null) }), [pathname]);
  // A trail set by one page never leaks onto the next.
  const items = override && override.path === pathname ? override.items : ROUTES.find(([pattern]) => pattern.test(pathname))?.[1] ?? [];
  return (
    <CrumbContext.Provider value={value}>
      {/* Shown only when there is a parent to go back to (Tickets › TKT-1088); a lone
          "Tickets" would just repeat the title. The row keeps its height either way, so
          the title stays in the same spot on every page. */}
      <div className="apex-page-breadcrumb">{items.length > 1 && <Breadcrumb items={items} />}</div>
      {children}
    </CrumbContext.Provider>
  );
}

/** A detail page names its own trail (e.g. Tickets › TKT-1088). Pass null until it is known. */
export function usePageCrumbs(items: BreadcrumbItem[] | null) {
  const context = useContext(CrumbContext);
  const key = items ? JSON.stringify(items) : '';
  useEffect(() => {
    if (!context) return;
    context.set(items);
    return () => context.set(null);
  }, [context, key]); // eslint-disable-line react-hooks/exhaustive-deps
}
