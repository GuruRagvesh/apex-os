'use client';

import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import type { BreadcrumbItem } from './breadcrumb';
import { BackButton } from './back-button';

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
  [/^\/attendance\/import/, [{ label: 'Attendance import' }]],
  [/^\/attendance\/payroll/, [{ label: 'Payroll' }]],
  [/^\/attendance/, [{ label: 'My attendance' }]],
  [/^\/leave/, [{ label: 'My Attendance', href: '/attendance' }, { label: 'Leave' }]],
  [/^\/team/, [{ label: 'My team' }]],
  [/^\/teams/, [{ label: 'Teams' }]],
  [/^\/calendar/, [{ label: 'Calendar' }]],
  [/^\/users\/clearance/, [{ label: 'Users & Roles', href: '/users' }, { label: 'Clearance' }]],
  [/^\/users\/transfers/, [{ label: 'Users & Roles', href: '/users' }, { label: 'Transfers' }]],
  [/^\/users/, [{ label: 'Users & roles' }]],
  [/^\/departments/, [{ label: 'Departments' }]],
  [/^\/assets/, [{ label: 'Inventory management' }]],
  [/^\/asset-forms/, [{ label: 'Asset forms' }]],
  [/^\/admin\/activity/, [{ label: 'Activity log' }]],
  [/^\/admin\/approvals/, [{ label: 'Home', href: '/dashboard' }, { label: 'Approvals' }]],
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
  // The step just before this page is where Back goes.
  const parent = items.length > 1 ? items[items.length - 2] : null;
  return (
    <CrumbContext.Provider value={value}>
      {/* The grey trail is gone (owner, 3 Dec, canvas page 23): a page one step below another
          shows one "← Back to <the step before>" button instead. A lone "Tickets" has nowhere to
          go back to, so the row stays empty and is hidden (globals.css). */}
      <div className="apex-page-breadcrumb">{parent?.href && <BackButton to={parent.label} href={parent.href} />}</div>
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
