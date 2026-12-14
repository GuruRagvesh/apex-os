'use client';

// HrShell: the Analytics -> HR Management area around every /analytics/hr page.
// The owner's design header (green "hero"): "HR Management", the tab's name as
// the title, and the People / Attendance / Assets switch, showing only the tabs
// switched on for this person (GET /hr-analytics/access; the server answers 404
// or 403 for the rest). /analytics/hr, or a tab that is off, goes to the
// person's first allowed tab. A tab can put its own controls inside the hero
// (People: the filter row and the KPI cards) through <HrHero>.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { cn } from '@apex/shared-utilities';
import styles from './hr-management.module.css';
import { hrFont } from './hr-font';
import { allowedTabs, hrRedirectTarget, HR_TABS, tabForPath } from './hr-nav';
import { useHrAccess } from './use-hr-access';
import { announceHashChange, sectionForHash, useLocationHash, viewFor } from './hr-view-mode';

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
    <HrShellView tabs={tabs} current={current}>
      {body}
    </HrShellView>
  );
}

const HeroSlot = createContext<HTMLElement | null>(null);

/** Renders its children inside the shell's green header, under the title row. */
export function HrHero({ children }: { children: ReactNode }) {
  const slot = useContext(HeroSlot);
  return slot ? createPortal(children, slot) : null;
}

/** The shell's markup alone (no access check): used by HrShell, and by the dev-only design fixture. */
export function HrShellView({ tabs, current, children }: { tabs: ReturnType<typeof allowedTabs>; current: ReturnType<typeof tabForPath>; children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  // The switch keeps you in the sidebar section you came from (APEX WORKFORCE or APEX INTELLIGENCE).
  const section = sectionForHash(useLocationHash());
  const title = HR_TABS.find((t) => t.key === current)?.label ?? 'HR Management';
  return (
    <div className={cn(styles.root, hrFont.variable, "apex-green-section")} data-hr="root">
      <section className={styles.hero}>
        <div className={styles.top}>
          <div>
            <div className={styles.crumb}>HR Management</div>
            <div className={styles.ttl}><h1>{title}</h1></div>
          </div>
          {tabs.length > 0 && (
            <nav aria-label="HR Management tabs" className={styles.tabs}>
              {tabs.map((tab) => {
                const selected = current === tab.key;
                return (
                  <Link key={tab.key} href={`${tab.href}#${viewFor(tab.key, section)}`} onClick={announceHashChange} aria-current={selected ? 'page' : undefined} className={cn(selected && styles.on)}>
                    {tab.label}
                  </Link>
                );
              })}
            </nav>
          )}
        </div>
        <div ref={setSlot} />
      </section>
      <HeroSlot.Provider value={slot}>
        <div style={{ minWidth: 0 }}>{children}</div>
      </HeroSlot.Provider>
    </div>
  );
}
