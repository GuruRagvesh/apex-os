'use client';

// Adapted from intern source (src/components/layout/Sidebar.tsx). Structure,
// classes, and behavior are ported as-is; only the nav hrefs (real /sales-crm/*
// routes instead of intern's bare routes) and the active-path check (extended
// to also treat /sales-crm as the Dashboard item, since that route renders the
// same dashboard) were adapted. The approved "Back to Apex" control (top of the
// sidebar, before the branding) is the one deliberate link out of the CRM, to the
// canonical Apex dashboard, through the router (same tab, session untouched).
// Phase 0E: the list comes from CRM_ROUTES filtered by the backend
// entitlement's actions (lib/crm-routes.ts), not a fixed array.

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { APP_NAME } from '@apex/sales-crm-shared';
import styles from '../styles/shell.module.css';
import { CRM_ROUTES, canOpenRoute, isRouteLive, seesUnmigratedPreview, type CrmEntitlementLike } from '../lib/crm-routes';
import {
  LayoutDashboard,
  BarChart3,
  Target, Route,
  ClipboardList,
  Handshake,
  Building2,
  GraduationCap,
  Database,
  Settings,
  ArrowLeft,
  PanelLeftClose,
  PanelLeftOpen,
  GitBranch,
  ChevronDown,
} from 'lucide-react';

const ICONS: Record<string, typeof LayoutDashboard> = {
  '/sales-crm/dashboard': LayoutDashboard,
  '/sales-crm/analytics': BarChart3,
  '/sales-crm/leads': Target,
  '/sales-crm/journey': Route,
  '/sales-crm/requirements-sourcing': ClipboardList,
  '/sales-crm/deals': Handshake,
  '/sales-crm/clients': Building2,
  '/sales-crm/trainers': GraduationCap,
  '/sales-crm/database': Database,
  '/sales-crm/settings': Settings,
};

interface SidebarProps {
  entitlement?: CrmEntitlementLike | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onNavItemClick?: () => void;
}

/** The id the Topbar's menu button controls. */
export const SIDEBAR_ID = 'sales-crm-sidebar';

/** The canonical Apex home: the one destination "Back to Apex" has. */
export const BACK_TO_APEX_HREF = '/dashboard';

export default function Sidebar({ collapsed, onToggleCollapse, onNavItemClick, entitlement = null }: SidebarProps) {
  const pathname = usePathname();
  // Pipeline starts collapsed on every render, including on the Clients page; the person expands it when they need it.
  const [pipelineOpen, setPipelineOpen] = useState(false);
  // Only pages the backend entitlement allows. Unmigrated pages are marked.
  const preview = seesUnmigratedPreview(entitlement);
  const items = CRM_ROUTES.filter((r) => canOpenRoute(r, entitlement)).map((r) => ({ ...r, icon: ICONS[r.href] ?? LayoutDashboard, pending: !isRouteLive(r) }));

  return (
    <aside id={SIDEBAR_ID} className={styles.sidebar} aria-label="Sales CRM navigation">
      {/* Back to Apex: first control in the sidebar, before the branding. Always named; icon only when collapsed. */}
      <Link
        href={BACK_TO_APEX_HREF}
        className={styles['sidebar-back']}
        aria-label="Back to Apex"
        title={collapsed ? 'Back to Apex' : undefined}
        onClick={onNavItemClick}
      >
        <span className={styles['sidebar-back-icon']}><ArrowLeft size={18} aria-hidden="true" /></span>
        <span className={styles['sidebar-back-label']}>Back to Apex</span>
      </Link>

      {/* Logo */}
      <div className={styles['sidebar-logo']}>
        <div className={styles['sidebar-logo-icon']}>S</div>
        <span className={styles['sidebar-logo-text']}>{APP_NAME}</span>
        <button
          className={styles['sidebar-toggle']}
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>

      {/* Navigation */}
      <nav className={styles['sidebar-nav']} aria-label="Sales CRM pages">
        <ul className={styles['sidebar-nav-list']}>
          {items.map((item) => {
            const Icon = item.icon;
            const isDashboard = item.href === '/sales-crm/dashboard';
            const isActive = isDashboard
              ? pathname === '/sales-crm' || pathname === item.href || pathname.startsWith(`${item.href}/`)
              : pathname === item.href || pathname.startsWith(`${item.href}/`);

            if (item.href === '/sales-crm/clients') {
              return (
                <li key="pipeline" className={styles['sidebar-nav-group']}>
                  <button
                    type="button"
                    className={`${styles['sidebar-nav-item']} ${styles['sidebar-nav-group-toggle']} ${isActive ? styles['sidebar-nav-item-active'] : ''}`}
                    aria-expanded={pipelineOpen}
                    aria-controls="sales-crm-pipeline-children"
                    title={collapsed ? 'Pipeline' : undefined}
                    onClick={() => setPipelineOpen((open) => !open)}
                  >
                    <span className={styles['sidebar-nav-icon']}><GitBranch size={20} /></span>
                    <span className={styles['sidebar-nav-label']}>Pipeline</span>
                    <ChevronDown size={15} aria-hidden="true" className={`${styles['sidebar-nav-chevron']} ${pipelineOpen ? styles['sidebar-nav-chevron-open'] : ''}`} />
                  </button>
                  {pipelineOpen && (
                    <ul id="sales-crm-pipeline-children" className={styles['sidebar-nav-children']}>
                      <li>
                        <Link
                          href={item.href}
                          className={`${styles['sidebar-nav-item']} ${styles['sidebar-nav-child']} ${isActive ? styles['sidebar-nav-item-active'] : ''}`}
                          title={collapsed ? item.label : undefined}
                          aria-current={isActive ? 'page' : undefined}
                          onClick={onNavItemClick}
                        >
                          <span className={styles['sidebar-nav-icon']}><Icon size={16} /></span>
                          <span className={styles['sidebar-nav-label']}>{item.label}</span>
                          {isActive && <div className={styles['sidebar-active-indicator']} />}
                        </Link>
                      </li>
                    </ul>
                  )}
                </li>
              );
            }

            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className={`${styles['sidebar-nav-item']} ${isActive ? styles['sidebar-nav-item-active'] : ''}`}
                  title={collapsed ? item.label : undefined}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={onNavItemClick}
                >
                  <span className={styles['sidebar-nav-icon']}>
                    <Icon size={20} />
                  </span>
                  <span className={styles['sidebar-nav-label']}>
                    {item.label}
                    {item.pending && (
                      <span style={{ marginLeft: 6, fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.05em', opacity: 0.7 }}>
                        {preview ? 'Preview' : 'Pending'}
                      </span>
                    )}
                  </span>
                  {isActive && <div className={styles['sidebar-active-indicator']} />}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Footer */}
      <div className={styles['sidebar-footer']}>
        <div className={styles['sidebar-footer-divider']} />
        <p className={styles['sidebar-footer-text']} title={`${APP_NAME} · All workspace pages live on Apex OS`}>
          {APP_NAME} · All workspace pages live on Apex OS
        </p>
      </div>
    </aside>
  );
}
