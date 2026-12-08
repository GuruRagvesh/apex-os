'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useAuthStore } from '@/store/auth.store';
import { showsSalesCrmWorkspace, useSalesCrmAccess } from '@apex/sales-crm-shared/api';
import { cn } from '@apex/shared-utilities';
import { useQuery } from '@tanstack/react-query';
import { workdayApi } from '@/lib/api';
import {
  LayoutDashboard, Ticket, Kanban, FolderKanban,
  Users, Building2, LogOut, Settings,
  Activity, ChevronDown, Handshake, BarChart3,
  CalendarCheck,
  PanelLeftClose, PanelLeftOpen, X,
  Package,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { UserAvatar } from '@apex/shared-ui/components/user-avatar';
import { markDeliberateSignOut } from '@/lib/return-path';
import { useInsightsAccess } from '@/components/insights/use-insights-access';
import { insightsNavItem } from '@/components/insights/insights-nav';
import { useHrAccess, useMyAssetsWaitingCount } from '@/components/hr-management/use-hr-access';
import { HR_BASE, MY_ASSETS_HREF, hrManagementNavItem, retiringInventory, splitSelfService, withoutRetired } from '@/components/hr-management/hr-nav';

// ── Skeleton shown before Zustand hydrates ────────────────────────────────────
function SidebarSkeleton() {
  return (
    <aside className="apex-navigation-font w-64 flex flex-col" style={{ backgroundColor: '#0B1220', borderRight: '1px solid rgba(30,41,59,0.5)' }}>
      {/* Logo */}
      <div className="p-5" style={{ borderBottom: '1px solid rgba(30,41,59,0.5)' }}>
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-[12px] flex-shrink-0"
            style={{ background: 'linear-gradient(135deg, #1e40af 0%, #4f46e5 100%)' }}
          />
          <div className="space-y-1.5">
            <div className="h-3.5 w-16 bg-slate-700 rounded animate-pulse" />
            <div className="h-2.5 w-20 bg-slate-800 rounded animate-pulse" />
          </div>
        </div>
      </div>
      {/* Nav bars */}
      <nav className="flex-1 p-3 space-y-2">
        <div className="h-2.5 w-10 bg-slate-800 rounded mx-3 mb-3 animate-pulse" />
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-9 rounded-[12px] bg-slate-800 animate-pulse" style={{ animationDelay: `${i * 60}ms` }} />
        ))}
      </nav>
      {/* Bottom user area */}
      <div className="p-3" style={{ borderTop: '1px solid rgba(30,41,59,0.5)' }}>
        <div className="flex items-center gap-3 px-3 py-2.5 rounded-[12px] bg-slate-800/60">
          <div className="w-8 h-8 rounded-full bg-slate-700 animate-pulse flex-shrink-0" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3 w-24 bg-slate-700 rounded animate-pulse" />
            <div className="h-2.5 w-16 bg-slate-800 rounded animate-pulse" />
          </div>
        </div>
      </div>
    </aside>
  );
}

// ── Nav definitions ───────────────────────────────────────────────────────────
const BASE_NAV = [
  { href: '/dashboard', label: 'Home',          icon: LayoutDashboard },
  { href: '/tickets',   label: 'Tickets',       icon: Ticket          },
  { href: '/kanban',    label: 'Kanban Board',  icon: Kanban          },
  { href: '/projects',  label: 'Projects',      icon: FolderKanban    },
  // Manage Teams is gone (QC): teams are created and managed inside their
  // department. Managers and HR, who used Manage Teams, reach their own
  // departments here; admins have Departments in the Admin section.
  { href: '/departments', label: 'Departments', icon: Building2       },
  { href: '/attendance', label: 'My Attendance', icon: CalendarCheck  },
];

// My Team is removed from the menu (owner, 7 Dec 2026).
// Departments is its own item right below Users & Roles for admins (owner, 7 Dec 2026), no
// longer a branch under it. Managers and HR keep it in the main group.
// Analytics, Attendance Console (monthly report download) and Insights stay in the menu until
// the HR Management switch retires them; never hard-removed (staging's switch rule).
const MANAGER_NAV   = [
  { href: '/analytics',        label: 'Analytics',          icon: BarChart3     },
  { href: '/attendance/admin', label: 'Attendance Console', icon: CalendarCheck },
];
const ADMIN_NAV     = [
  { href: '/users',       label: 'Users & Roles',  icon: Users     },
  { href: '/departments', label: 'Departments',    icon: Building2 },
  { href: '/assets',      label: 'Inventory Management', icon: Package  },
];

const SETTINGS_NAV  = [{ href: '/settings', label: 'Settings',      icon: Settings  }];

// Below Tailwind's md breakpoint (768px). False on the server and first render.
function useIsPhone(): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767.98px)');
    const update = () => setPhone(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return phone;
}

// ── Sidebar ───────────────────────────────────────────────────────────────────
export function Sidebar({ mobileOpen = false, onMobileClose }: { mobileOpen?: boolean; onMobileClose?: () => void } = {}) {
  const pathname            = usePathname();
  const router              = useRouter();
  const { user, logout, hasHydrated } = useAuthStore();
  // Sales CRM entitlement from the backend (/auth/me → salesCrm), re-read on
  // login, after rehydration and whenever the signed-in user changes.
  const salesCrm = useSalesCrmAccess();
  const refreshSalesCrm = salesCrm.refresh;
  useEffect(() => {
    if (!hasHydrated) return;
    void refreshSalesCrm(user?.id);
  }, [hasHydrated, user?.id, refreshSalesCrm]);
  const [apexMode, setApexMode]       = useState<string>('super_admin');
  const [showModuleMenu, setShowModuleMenu] = useState(false);
  const moduleMenuRef = useRef<HTMLDivElement>(null);

  // Tuck/collapse — default expanded, read the persisted preference in a
  // useEffect after mount (not a lazy useState initializer) so the server-
  // rendered/first-client-render markup always matches, avoiding a hydration
  // mismatch. A brief flash of the expanded rail on load for users who chose
  // collapsed is the accepted tradeoff of this safer approach.
  const [collapsedPref, setCollapsed] = useState(false);
  const [sidebarMounted, setSidebarMounted] = useState(false);
  // Below 768px the sidebar is a full-width drawer: never the icon rail.
  const isPhone = useIsPhone();
  const collapsed = collapsedPref && !isPhone;
  const asideRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const { data: workdayData } = useQuery({
    queryKey: ['workday-today'],
    queryFn: () => workdayApi.getToday() as Promise<any>,
    enabled: !!user,
  });
  const workStatus = (workdayData as any)?.session?.status ?? 'OFFLINE';
  // The footer profile card opens your own profile in Settings (owner, 7 Dec), not the Users & Roles record.
  const profileHref = '/settings?tab=profile';
  // HR Management and My assets: shown only when their feature switches are on
  // (GET /hr-analytics/access). Off, unknown or failed: the sidebar is as before.
  const hrAccess = useHrAccess().data;
  // Asset requests waiting for my decision as a manager: a count on My assets (only while it is switched on).
  const myAssetsWaiting = useMyAssetsWaitingCount(hrAccess?.selfService?.myAssets === true);
  const hrItem = hrManagementNavItem(hrAccess);
  // Insights: one Main-section item for anyone whose role may open at least one tab.
  const insightsItem = insightsNavItem(useInsightsAccess().data);

  const handleLogout = () => {
    if (['WORKING', 'ON_BREAK', 'IDLE'].includes(workStatus)) {
      const confirmLogout = window.confirm(
        "Logout closes your app session, but does not end your workday. Use 'End Day' to close attendance.\n\nAre you sure you want to log out anyway?"
      );
      if (!confirmLogout) return;
    }
    markDeliberateSignOut();
    logout();
  };

  // Read the persisted tuck/collapse preference once, after mount.
  useEffect(() => {
    setCollapsed(localStorage.getItem('apex.sidebar.collapsed') === 'true');
    setSidebarMounted(true);
  }, []);

  // Persist the preference on every change after the initial read above —
  // guarded on sidebarMounted so this doesn't overwrite a stored 'true' with
  // the default 'false' before the read effect has run.
  useEffect(() => {
    if (!sidebarMounted) return;
    localStorage.setItem('apex.sidebar.collapsed', String(collapsedPref));
  }, [collapsedPref, sidebarMounted]);

  // Drawer: close on navigation; Escape closes; the page behind cannot scroll;
  // focus moves into the drawer and returns to whatever opened it.
  useEffect(() => { onMobileClose?.(); }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!mobileOpen || !isPhone) return;
    const opener = document.activeElement as HTMLElement | null;
    const main = document.getElementById('apex-main-content');
    const prevBody = document.body.style.overflow;
    const prevMain = main?.style.overflow ?? '';
    document.body.style.overflow = 'hidden';
    if (main) main.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onMobileClose?.(); return; }
      if (e.key !== 'Tab' || !asideRef.current) return;
      const items = Array.from(asideRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevBody;
      if (main) main.style.overflow = prevMain;
      (opener && document.contains(opener) ? opener : document.querySelector<HTMLElement>('[data-apex-menu-button]'))?.focus();
    };
  }, [mobileOpen, isPhone]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close the workspace module switcher on outside click or route change
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (moduleMenuRef.current && !moduleMenuRef.current.contains(e.target as Node)) {
        setShowModuleMenu(false);
      }
    };
    if (showModuleMenu) document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showModuleMenu]);
  useEffect(() => { setShowModuleMenu(false); }, [pathname]);

  // Show skeleton until Zustand has rehydrated from localStorage
  if (!hasHydrated) return <SidebarSkeleton />;

  const role        = (user?.role as any)?.name ?? (typeof user?.role === 'string' ? user.role : '');
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const isAdmin      = role === 'ADMIN' || isSuperAdmin;
  const isManager    = role === 'MANAGER' || isAdmin;
  // isHR is a separate boolean flag on the user, not a role — same pattern already
  // used on the team/leave/users pages ((user as any)?.isHR).
  const isHR         = Boolean((user as any)?.isHR);

  // Nav items based on role / mode
  // Departments in the main section is for Managers and HR only (their own
  // departments and teams), never Employee/Intern/plain Team Lead. Admins see it
  // in the Admin section, so it is not listed twice. Filtered out of the array
  // entirely (not just visually hidden) for roles that shouldn't see it.
  const showScopedDepartments = (isManager || isHR) && !isAdmin;
  const scopedMainNav = BASE_NAV.filter((item) => item.href !== '/departments' || showScopedDepartments);
  // My assets switched on: My attendance moves from Main to Self-service. Off: Main is unchanged.
  const { main: mainNav, selfService: selfServiceNav } = splitSelfService(scopedMainNav, hrAccess);
  // analytics.hrManagement on: Inventory Management leaves the Admin section (its URL redirects). Off: unchanged.
  const adminNav      = withoutRetired(ADMIN_NAV, hrAccess);
  // analytics.hrManagement on: Analytics, Attendance Console and Insights leave the sidebar (their URLs redirect). Off: unchanged.
  const isTeamLead    = role === 'TEAM_LEAD' || isManager;
  const managerNav    = withoutRetired(MANAGER_NAV, hrAccess);
  const mainExtra     = insightsItem ? withoutRetired([insightsItem], hrAccess) : [];
  const showReports   = isTeamLead && managerNav.length > 0;
  const showAdminSect = isAdmin;

  // Workspace module switcher (HRMS / Sales CRM) — separate "rooms" from the main
  // Apex OS execution workspace, gated independently of the main nav above.
  // isAdmin already includes isSuperAdmin (see role flags above). No MANAGER preview
  // tier — MANAGER has no existing explicit product permission for HRMS/CRM data.
  const showHRMS = isHR || isAdmin;
  // Sales CRM: shown only when the backend's central evaluator says this person
  // has workspace access (role, department default or explicit grant). No
  // SALES role exists and none is inferred here; the backend still authorizes
  // every CRM request on its own.
  const showCRM  = showsSalesCrmWorkspace(salesCrm, user?.id);
  const showModuleSwitcher = showHRMS || showCRM;

  const moduleItems = [
    { href: '/dashboard', label: 'Apex OS Home', icon: LayoutDashboard },
    ...(showHRMS ? [{ href: '/hrms', label: 'HRMS', icon: Users }] : []),
    ...(showCRM ? [{ href: '/sales-crm', label: 'Sales CRM', icon: Handshake }] : []),
  ];

  // ── Intern-style animated nav button ──────────────────────────────────────
  function NavItem({ href, label, icon: Icon, count }: { href: string; label: string; icon: any; count?: number | null }) {
    const badge = count && count > 0 ? (count > 99 ? '99+' : String(count)) : null;
    const badgeTitle = badge ? `${label}: ${count} waiting for your decision` : label;
    // HR Management lives under /analytics/hr; there the ticket "Analytics" item is not the current page.
    const active = pathname === href
      || (pathname.startsWith(href + '/') && !(href === '/analytics' && pathname.startsWith(HR_BASE)))
      || (href === '/attendance' && pathname.startsWith('/leave'));

    // Blue & white design: the selected page is a white rounded strip with navy
    // text; other items are light text on the navy rail.
    if (collapsed) {
      return (
        <Link href={href} title={badgeTitle} aria-current={active ? 'page' : undefined}>
          <div
            className={cn(
              'relative flex items-center justify-center py-2.5 rounded-[12px] transition-colors cursor-pointer',
              active ? 'bg-[var(--apex-nav-active-bg,#FFFFFF)] text-[var(--apex-nav-active-text,#0A1B42)]' : 'text-white/70 hover:bg-white/10 hover:text-white',
            )}
          >
            <Icon size={18} className="flex-shrink-0" />
            {badge && <span className={cn('absolute right-1 top-1 min-w-[16px] rounded-full px-1 text-center text-[10px] font-bold leading-4', active ? 'bg-[var(--apex-nav-active-text,#0A1B42)] text-[var(--apex-nav-active-bg,#FFFFFF)]' : 'bg-white text-[#0A1B42]')} aria-hidden="true">{badge}</span>}
          </div>
        </Link>
      );
    }

    return (
      <Link href={href} aria-current={active ? 'page' : undefined}>
        <div
          className={cn(
            'flex items-center gap-3 h-10 px-3 rounded-[12px] text-[14px] transition-colors cursor-pointer',
            active ? 'bg-[var(--apex-nav-active-bg,#FFFFFF)] text-[var(--apex-nav-active-text,#0A1B42)] font-bold' : 'text-white/85 font-medium hover:bg-white/10 hover:text-white',
          )}
        >
          <Icon size={18} strokeWidth={1.8} className="flex-shrink-0" />
          <span className="flex-1 leading-none">{label}</span>
          {badge && (
            <span className={cn('ml-auto min-w-[20px] rounded-full px-1.5 text-center text-[12px] font-bold leading-5', active ? 'bg-[var(--apex-nav-active-text,#0A1B42)] text-[var(--apex-nav-active-bg,#FFFFFF)]' : 'bg-white text-[#0A1B42]')} title={badgeTitle}>
              {badge}<span className="sr-only"> waiting for your decision</span>
            </span>
          )}
        </div>
      </Link>
    );
  }

  // Groups are separated by a thin divider line instead of a text label. The
  // first group ("Main") needs no divider above it.
  function SectionLabel({ children }: { children: React.ReactNode }) {
    if (children === 'Main') return null;
    return <div role="separator" aria-label={String(children)} className="my-2.5 mx-1.5 h-px" style={{ background: 'rgba(255,255,255,0.16)' }} />;
  }

  return (
    <>
    {/* Phone drawer overlay */}
    {mobileOpen && (
      <div className="fixed inset-0 z-40 bg-black/50 md:hidden" onClick={onMobileClose} aria-hidden="true" />
    )}
    <aside
      ref={asideRef}
      id="apex-sidebar"
      aria-label="Main navigation"
      {...(isPhone ? { role: 'dialog', 'aria-modal': mobileOpen ? true : undefined, 'aria-hidden': mobileOpen ? undefined : true } : {})}
      className={cn(
        'apex-navigation-font flex flex-col flex-shrink-0 md:transition-all md:duration-300 md:ease-in-out',
        // Phone: fixed off-canvas drawer, out of the tab order while closed.
        // It becomes visible (and focusable) at once when opened, and stays
        // visible until the slide-out finishes when closed.
        'max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 max-md:w-72 max-md:max-w-[85vw] max-md:overflow-y-auto',
        mobileOpen
          ? 'max-md:translate-x-0 max-md:[transition:transform_300ms_ease-out,visibility_0s]'
          : 'max-md:-translate-x-full max-md:invisible max-md:[transition:transform_300ms_ease-in,visibility_0s_300ms]',
        collapsed ? 'md:w-20' : 'md:w-64',
      )}
      style={{ backgroundColor: 'var(--apex-sidebar, #0A1B42)' }}
    >
      {/* Logo / workspace switcher / tuck-expand control — everything here stays
          inside the sidebar's own bounds, no absolute edge positioning. */}
      {isPhone && (
        <div className="flex justify-end px-3 pt-3 md:hidden">
          <button
            ref={closeRef}
            type="button"
            onClick={onMobileClose}
            aria-label="Close navigation menu"
            className="w-9 h-9 rounded-[12px] flex items-center justify-center border border-white/10 bg-white/5 hover:bg-white/10 text-slate-300"
          >
            <X size={16} />
          </button>
        </div>
      )}
      <div className={cn('relative', collapsed ? 'p-4' : 'px-3.5 pt-4 pb-2.5')} ref={moduleMenuRef}>
        {collapsed ? (
          <div className="flex flex-col items-center gap-3">
            <Link href="/dashboard" title="Apex OS Home">
              <div className="w-10 h-10 rounded-[12px] flex items-center justify-center bg-[#FFFFFF]">
                <span className="text-[var(--apex-ink,#0A1B42)] font-extrabold text-xl">A</span>
              </div>
            </Link>
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="w-8 h-8 rounded-[12px] flex items-center justify-center border border-white/10 bg-white/5 hover:bg-white/10 text-slate-300 transition-colors"
            >
              <PanelLeftOpen size={16} />
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 rounded-[14px] p-2" style={{ background: 'rgba(255,255,255,0.06)' }}>
              <Link href="/dashboard" className="flex items-center gap-2.5 flex-1 min-w-0">
                <div className="w-10 h-10 rounded-[12px] flex items-center justify-center flex-shrink-0 bg-[#FFFFFF]">
                  <span className="text-[var(--apex-ink,#0A1B42)] font-extrabold text-xl">A</span>
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-white text-[14px] leading-tight truncate">Apex OS</p>
                  <p className="text-xs text-white/70 leading-tight truncate">Enterprise Execution OS</p>
                </div>
              </Link>

              {/* Module chevron = switch workspace. Separate, distinctly-styled
                  button below = collapse/expand sidebar. Kept apart so the two
                  controls are never confused for one another. */}
              {showModuleSwitcher && (
                <button
                  onClick={() => setShowModuleMenu((v) => !v)}
                  className="w-8 h-8 flex items-center justify-center rounded-[12px] text-white/70 hover:text-white hover:bg-white/10 transition-colors flex-shrink-0"
                  title="Switch workspace"
                >
                  <ChevronDown size={16} className={cn('transition-transform', showModuleMenu && 'rotate-180')} />
                </button>
              )}

              <button
                type="button"
                onClick={() => setCollapsed(true)}
                aria-label="Tuck sidebar"
                title="Tuck sidebar"
                className="w-8 h-8 rounded-[12px] flex items-center justify-center text-white/70 hover:bg-white/10 hover:text-white transition-colors flex-shrink-0"
              >
                <PanelLeftClose size={16} />
              </button>
            </div>

            {showModuleSwitcher && showModuleMenu && (
              <div
                className="absolute left-3.5 right-3.5 top-[76px] z-50 rounded-[14px] overflow-hidden"
                style={{ backgroundColor: 'var(--apex-sidebar, #0A1B42)', border: '1px solid rgba(255,255,255,0.16)', boxShadow: '0 16px 32px rgba(0,11,43,0.5)' }}
              >
                <p className="px-3 pt-2.5 pb-1.5 text-[12px] font-bold uppercase tracking-[0.06em] text-white/70">Workspaces</p>
                <div className="p-1.5 pt-0 space-y-0.5">
                  {moduleItems.map((item) => {
                    const active = pathname === item.href || pathname.startsWith(item.href + '/');
                    return (
                      <button
                        key={item.href}
                        onClick={() => { setShowModuleMenu(false); router.push(item.href); }}
                        className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[12px] text-left text-[14px] transition-colors hover:bg-white/10"
                        style={{ color: active ? '#60a5fa' : '#cbd5e1' }}
                      >
                        <item.icon size={15} className="flex-shrink-0" style={{ color: active ? '#60a5fa' : '#64748b' }} />
                        <span className="flex-1 truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3.5 py-1.5 space-y-0.5 overflow-y-auto">
        <SectionLabel>Main</SectionLabel>

        {[...mainNav, ...mainExtra].map((item) => <NavItem key={item.href} {...item} />)}

        {/* Analytics — team leads and above; HR Management when its feature switch is on */}
        {(showReports || hrItem) && (
          <>
            <SectionLabel>Analytics</SectionLabel>
            {hrItem && <NavItem key={hrItem.href} {...hrItem} />}
            {showReports && managerNav.map((item) => <NavItem key={item.href} {...item} />)}
          </>
        )}

        {/* Self-service — everyone, only when My assets is switched on */}
        {selfServiceNav.length > 0 && (
          <>
            <SectionLabel>Self-service</SectionLabel>
            {selfServiceNav.map((item) => <NavItem key={item.href} {...item} count={item.href === MY_ASSETS_HREF ? myAssetsWaiting : undefined} />)}
          </>
        )}

        {/* Admin section */}
        {showAdminSect && (
          <>
            <SectionLabel>Admin</SectionLabel>
            {adminNav.map((item) => <NavItem key={item.href} {...item} />)}
          </>
        )}

        {/* HR (a flag, not a role) sends asset forms from Inventory Management.
            Retired with the other Inventory link once the Assets tab is on too. */}
        {isHR && !isAdmin && !retiringInventory(hrAccess) && (
          <>
            <SectionLabel>HR</SectionLabel>
            <NavItem href="/assets" label="Inventory Management" icon={Package} />
          </>
        )}

        {/* Activity Log moved into Settings (owner, 2026-11-26): Organization › Activity log
            for Admin / Super Admin / Manager, Team › Activity log for Team Lead. */}

        {/* Settings — everyone */}
        <div className="my-2.5 mx-1.5 h-px" style={{ background: 'rgba(255,255,255,0.16)' }} />
        {SETTINGS_NAV.map((item) => <NavItem key={item.href} {...item} />)}
      </nav>

      {/* Footer area */}
      <div className="px-3.5 pt-3 pb-4">
        {/* User profile card */}
        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => router.push(profileHref)}
              title="Open my profile settings"
              aria-label="Open my profile settings"
              className="rounded-full transition-opacity hover:opacity-80"
            >
              <UserAvatar name={user?.name ?? 'U'} avatar={user?.avatar} photoUrl={(user as any)?.photoUrl} size="sm" />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="text-slate-500 hover:text-red-400 transition-colors"
              title="Logout"
              aria-label="Logout"
            >
              <LogOut size={16} />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1 rounded-[14px] p-1.5" style={{ background: 'rgba(255,255,255,0.06)' }}>
            <button type="button" onClick={() => router.push(profileHref)} title="Open my profile settings"
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[12px] px-2 py-1.5 text-left transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400">
              <UserAvatar name={user?.name ?? 'U'} avatar={user?.avatar} photoUrl={(user as any)?.photoUrl} size="sm" />
              <div className="flex-1 min-w-0">
                <p className="text-[14px] font-semibold text-white truncate leading-tight">{user?.name}</p>
                {role && <p className="text-xs text-white/70 truncate leading-tight">{role.split('_').map((w: string) => w.charAt(0) + w.slice(1).toLowerCase()).join(' ')}</p>}
              </div>
            </button>
            <button
              onClick={handleLogout}
              className="w-8 h-8 rounded-[12px] flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors flex-shrink-0"
              title="Logout"
            >
              <LogOut size={16} />
            </button>
          </div>
        )}
      </div>
    </aside>
    </>
  );
}
