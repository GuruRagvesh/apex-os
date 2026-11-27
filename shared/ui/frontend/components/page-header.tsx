'use client';

import type { ReactNode } from 'react';
import type { BreadcrumbItem } from './breadcrumb';
import { usePageCrumbs } from './page-breadcrumb';

interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** Shown in the shared breadcrumb row above the page (one row for every page). */
  breadcrumb?: BreadcrumbItem[];
  /** Page actions, shown on the right. Put the one primary button last. */
  actions?: ReactNode;
}

// The one page header: title (same size and spot on every page), optional one-line
// description, and actions on the right. The breadcrumb lives in the row above it.
export function PageHeader({ title, description, breadcrumb, actions }: PageHeaderProps) {
  usePageCrumbs(breadcrumb && breadcrumb.length > 0 ? breadcrumb : null);
  return (
    <header className="apex-page-header">
      <div className="min-w-0">
        <h1 className="apex-page-title">{title}</h1>
        {description && <p className="apex-page-description">{description}</p>}
      </div>
      {actions && <div className="apex-page-header-actions">{actions}</div>}
    </header>
  );
}
