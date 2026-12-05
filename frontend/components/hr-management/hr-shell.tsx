'use client';

// HrShell: the Analytics -> HR Management area around every /analytics/hr page.
// Breadcrumb, title and the People / Attendance / Assets switch, showing only
// the tabs switched on for this person (GET /hr-analytics/access; the server
// answers 404 or 403 for the rest). /analytics/hr, or a tab that is off, goes
// to the person's first allowed tab.
import { useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { cn } from '@apex/shared-utilities';
import styles from './hr-management.module.css';
import { allowedTabs, hrRedirectTarget, tabForPath } from './hr-nav';
import { useHrAccess } from './use-hr-access';

export function HrNotAvailable() {
  return (
    <div className={styles.card} role="status">
      <p className={styles.cardTitle}>This page is not available</p>
      <p className={styles.muted}>It is not switched on for your account.</p>
    </div>
  );
}

export function HrShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '/analytics/hr';
  const router = useRouter();
  const access = useHrAccess();
  const tabs = allowedTabs(access.data);
  const current = tabForPath(pathname);
  const target = hrRedirectTarget(pathname, access.data);

  useEffect(() => {
    if (target) router.replace(target);
  }, [target, router]);

  let body: ReactNode = null;
  if (access.isError || (access.data && tabs.length === 0)) body = <HrNotAvailable />;
  else if (current && tabs.some((t) => t.key === current)) body = children;

  return (
    <div className={styles.root} data-hr="root">
      <header className={styles.header}>
        <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
          <span>Analytics</span>
          <span aria-hidden="true">/</span>
          <span aria-current="page">HR Management</span>
        </nav>
        <h1 className={styles.title}>HR Management</h1>
        {tabs.length > 0 && (
          <nav aria-label="HR Management tabs" className={styles.tabs}>
            {tabs.map((tab) => {
              const selected = current === tab.key;
              return (
                <Link
                  key={tab.key}
                  href={tab.href}
                  aria-current={selected ? 'page' : undefined}
                  className={cn(styles.tab, selected && styles.tabActive)}
                >
                  {tab.label}
                </Link>
              );
            })}
          </nav>
        )}
      </header>
      <div style={{ minWidth: 0 }}>{body}</div>
    </div>
  );
}
