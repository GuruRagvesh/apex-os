'use client';

// The Analytics -> Work and Productivity and Team areas: the same green header
// as HR Management (its CSS module is reused, not copied), with this area's
// breadcrumb, title and tab switch. Only tabs switched on for this person show
// (GET /work-analytics/access; the server answers 404 or 403 for the rest).
// /analytics/work, or a tab that is off, goes to the person's first allowed tab.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { cn } from '@apex/shared-utilities';
import styles from '@/components/hr-management/hr-management.module.css';
import { hrFont } from '@/components/hr-management/hr-font';
import shell from './work-shell.module.css';
import { HrNotAvailable } from '@/components/hr-management/hr-shell';
import { allowedWpTabs, WP_TABS, wpRedirectTarget, wpTabForPath } from './work-nav';
import { useWorkAccess } from './use-work-access';
import { workApi, workKeys, type WpTab } from './work-api';

type ShellTab = { key: string; label: string; href: string };

const HeroSlot = createContext<HTMLElement | null>(null);

/** Renders its children inside the shell's green header, under the title row (a tab's filter row and KPI cards). */
export function WpHero({ children }: { children: ReactNode }) {
  const slot = useContext(HeroSlot);
  return slot ? createPortal(children, slot) : null;
}

/** The header markup alone (no access check): used by the shells and the dev-only design fixtures. */
export function WorkShellView({ crumb, title, tabs, current, label, children }: { crumb: string; title: string; tabs: ShellTab[]; current: string | null; label: string; children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <div className={cn(styles.root, shell.digits, hrFont.variable, 'apex-green-section')} data-wp="root">
      <section className={styles.hero}>
        <div className={styles.top}>
          <div>
            <div className={styles.crumb}>{crumb}</div>
            <div className={styles.ttl}><h1>{title}</h1></div>
          </div>
          {tabs.length > 0 && (
            <nav aria-label={label} className={styles.tabs}>
              {tabs.map((tab) => (
                <Link key={tab.key} href={tab.href} aria-current={current === tab.key ? 'page' : undefined} className={cn(current === tab.key && styles.on)}>
                  {tab.label}
                </Link>
              ))}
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

export function WpShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '/analytics/work';
  const router = useRouter();
  const access = useWorkAccess();
  const tabs = allowedWpTabs(access.data);
  const current = wpTabForPath(pathname);
  const target = wpRedirectTarget(pathname, access.data);

  useEffect(() => {
    if (target) router.replace(target);
  }, [target, router]);

  let body: ReactNode = null;
  if (access.isError || (access.data && tabs.length === 0)) body = <HrNotAvailable />;
  else if (current && tabs.some((t) => t.key === current)) body = children;

  const title = WP_TABS.find((t) => t.key === current)?.label ?? 'Work and Productivity';
  return (
    <WorkShellView crumb="Work and Productivity" title={title} tabs={tabs} current={current} label="Work and Productivity tabs">
      {body}
    </WorkShellView>
  );
}

export function TeamShell({ children }: { children: ReactNode }) {
  const access = useWorkAccess();
  let body: ReactNode = null;
  if (access.isError || (access.data && !access.data.team.visible)) body = <HrNotAvailable />;
  else if (access.data) body = children;
  return (
    <WorkShellView crumb="Analytics" title="Team" tabs={[]} current={null} label="Team views">
      {body}
    </WorkShellView>
  );
}

/**
 * Until a tab's own PR lands: the scope the server worked out for this person
 * (proof that access and scope work), and nothing that looks like a number.
 */
export function BeingBuilt({ tab, team, view }: { tab?: WpTab; team?: boolean; view: string }) {
  const query = useQuery({
    queryKey: team ? workKeys.teamView(view) : workKeys.wpView(tab!, view),
    queryFn: () => (team ? workApi.getTeamView(view) : workApi.getWpView(tab!, view)),
    retry: false,
  });
  return (
    <div className={styles.card} role="status">
      <p className={styles.cardTitle}>This page is being built</p>
      <p className={styles.muted}>
        {query.isError ? 'This page is not available.' : query.data ? `It will cover: ${query.data.scope.description}.` : 'Loading…'}
      </p>
    </div>
  );
}
