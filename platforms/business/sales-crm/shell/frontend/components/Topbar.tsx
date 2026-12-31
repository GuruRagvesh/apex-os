'use client';

// Adapted from intern source (src/components/layout/Topbar.tsx): search, import and add-lead actions, the account menu and the
// theme toggle. Adapted pieces:
//   - useAuth() comes from the shared auth adapter (Apex real auth), useTheme() from the CRM-local scoped theme
//   - every route is prefixed with /sales-crm, and the bare /sales-crm landing route is the Dashboard page
//   - logout redirects to /login, Apex's real login page
// WP-20 S6: the mock bell is gone (the app layer injects the shared Apex bell through `notificationBell`), the import button
// exists only for people whose evaluated entitlement holds the action, nothing is written to the browser's audit log, the
// standalone-data badge and the no-op profile and location entries are gone, and the account menu is keyboard-operable.

import { useState, useRef, useEffect, useId, useCallback } from 'react';
import { useAuth } from '@apex/sales-crm-shared';
import { salesCrmImportExportApi, useSalesCrmAccess } from '@apex/sales-crm-shared/api';
import ImportWorkflowDialog from '@apex/sales-crm-shared/components/ImportWorkflowDialog';
import QuickAdd from '@apex/sales-crm-shared/components/QuickAdd';
import { useTheme } from '../lib/theme';
import { createPortal } from 'react-dom';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import tokens from '../styles/tokens.module.css';
import shell from '../styles/shell.module.css';
import ui from '@apex/sales-crm-shared/styles/primitives.module.css';
import { dispatchSalesCrmShellSearch } from '@apex/sales-crm-shared';
import {
  type LucideIcon,
  Search,
  Import,
  Linkedin,
  Plus,
  Sun,
  Moon,
  Menu,
  LayoutDashboard,
  BarChart3,
  Target,
  Route,
  ClipboardList,
  Handshake,
  Database,
  Settings,
  Building2,
  GraduationCap,
  User,
  MapPin,
  LogOut,
} from 'lucide-react';

type LocationRefreshState =
  | { status: 'idle'; message: '' }
  | { status: 'loading'; message: 'Finding your location…' }
  | { status: 'success'; message: string }
  | { status: 'error'; message: string };

export const locationErrorMessage = (code?: number) => {
  if (code === 1) return 'Location permission was denied.';
  if (code === 2) return 'Your location is currently unavailable.';
  if (code === 3) return 'Location lookup timed out. Try again.';
  return 'Location could not be refreshed.';
};

const PAGE_ICONS: Record<string, LucideIcon> = {
  '/sales-crm/dashboard': LayoutDashboard,
  '/sales-crm/analytics': BarChart3,
  '/sales-crm/leads': Target,
  '/sales-crm/journey': Route,
  '/sales-crm/requirements-sourcing': ClipboardList,
  '/sales-crm/deals': Handshake,
  '/sales-crm/database': Database,
  '/sales-crm/settings': Settings,
  '/sales-crm/clients': Building2,
  '/sales-crm/trainers': GraduationCap,
};

const PAGE_LABELS: Record<string, string> = {
  '/sales-crm/dashboard': 'Sales Dashboard',
  '/sales-crm/analytics': 'Sales Reports',
  '/sales-crm/leads': 'Leads',
  '/sales-crm/journey': 'Client journey',
  '/sales-crm/requirements-sourcing': 'Requirement Sourcing',
  '/sales-crm/deals': 'Deals',
  '/sales-crm/database': 'Database',
  '/sales-crm/settings': 'Settings',
  '/sales-crm/clients': 'Clients',
  '/sales-crm/trainers': 'Trainers',
};

/** The page itself or a real child path of it. A look-alike such as `/sales-crm/leads-evil` is neither. */
export const isPageOrChild = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

/** The page's import action, from where the person is. Pages without an import entry return null. */
export function importActionFor(pathname: string): 'leads.import' | 'database.import' | null {
  // The top bar offers no import on the Dashboard (its own header no longer carries Import or Export either, 2026-11-30).
  if (isPageOrChild(pathname, '/sales-crm/leads')) return 'leads.import';
  if (isPageOrChild(pathname, '/sales-crm/database')) return 'database.import';
  return null;
}

const SEARCH_PLACEHOLDERS: Record<string, string> = {
  '/sales-crm/leads': 'Search leads, companies, contacts...',
  '/sales-crm/requirements-sourcing': 'Search requirements...',
  '/sales-crm/deals': 'Search deals, companies...',
  '/sales-crm/journey': 'Search clients and requirements...',
  '/sales-crm/clients': 'Search clients...',
  '/sales-crm/trainers': 'Search trainers and skills...',
  '/sales-crm/database': 'Search database records...',
};

/** A visible shell search must drive a real filter. Unsupported and detail pages return null and render no fake control. */
/** Why Dark is unavailable while the TechnoEdge Green palette is on. */
export const GREEN_NO_DARK_REASON = 'Green is set in Apex Settings and has no dark version';

export function shellSearchTarget(pathname: string): string | null {
  if (pathname === '/sales-crm' || pathname === '/sales-crm/dashboard') return '/sales-crm/leads';
  return Object.prototype.hasOwnProperty.call(SEARCH_PLACEHOLDERS, pathname) ? pathname : null;
}

export function shellSearchPlaceholder(pathname: string): string | null {
  if (pathname === '/sales-crm' || pathname === '/sales-crm/dashboard') return 'Search leads, deals, companies...';
  return SEARCH_PLACEHOLDERS[pathname] ?? null;
}

/** The empty element in the Apex top bar (frontend/components/layout/topbar.tsx) that takes a CRM page's own buttons. */
export const PAGE_ACTIONS_SLOT_ID = 'apex-page-actions';

interface TopbarProps {
  onToggleMobile: () => void;
  /** Whether the mobile navigation drawer is open, and the id of the drawer the menu button controls. */
  mobileOpen?: boolean;
  sidebarId?: string;
  /** The shared notification bell, injected by the app layer. */
  notificationBell?: React.ReactNode;
  /**
   * Inside the main Apex screen (owner, 14 Dec 2026): a page header. The Apex top bar already has the menu button, the bell
   * and the account menu, so they are not repeated here; search, Import / Add Lead, Quick Add and the theme toggle stay.
   */
  embedded?: boolean;
}

export default function Topbar({ onToggleMobile, mobileOpen = false, sidebarId = 'sales-crm-sidebar', notificationBell = null, embedded = false }: TopbarProps) {
  const { user, logout } = useAuth();
  const { theme, palette, setTheme } = useTheme();
  // TechnoEdge Green (chosen in Apex Settings) is light-only: while it is on, Dark is unavailable and says why.
  const greenOn = palette === 'green';
  const greenReasonId = useId();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const entitlement = useSalesCrmAccess((state) => state.entitlement);

  // Where the Apex top bar lets this page put its buttons; null when there is no such bar.
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setActionsSlot(embedded ? document.getElementById(PAGE_ACTIONS_SLOT_ID) : null); }, [embedded, pathname]);

  const isDashboardPath = pathname === '/sales-crm' || pathname === '/sales-crm/dashboard';
  const onLeadsPage = isPageOrChild(pathname, '/sales-crm/leads');
  const canCreateLeads = entitlement?.hasWorkspaceAccess === true && entitlement.actions.includes('leads.create');
  const showAddLead = onLeadsPage && canCreateLeads;
  // The import button exists only when the evaluated entitlement holds the action for this page. No role is consulted, and
  // without the action there is no button to refuse.
  const importAction = importActionFor(pathname);
  const showImport = importAction !== null && entitlement?.hasWorkspaceAccess === true && entitlement.actions.includes(importAction);
  const canImportLeads = entitlement?.hasWorkspaceAccess === true && entitlement.actions.includes('leads.import');
  // Quick Add (moved here from the Dashboard header, 2026-11-30): every authorized Sales CRM user, on every CRM page except Leads
  // (2026-12-02: the Leads page already has Add Lead and Add LinkedIn Lead). The popup itself offers only the choices the person's
  // actions allow and closes if access is revoked.
  // Inside Apex, New Lead and New Activity are in the Apex top bar's quick add panel (owner, 17 Dec 2026), so it is not repeated here.
  const canQuickAdd = !embedded && !onLeadsPage && entitlement?.hasWorkspaceAccess === true && entitlement.actions.includes('crm.workspace.open');

  const [searchDraft, setSearchDraft] = useState({ pathname, value: searchParams.get('search') ?? '' });
  const searchQuery = searchDraft.pathname === pathname ? searchDraft.value : searchParams.get('search') ?? '';
  const searchTarget = shellSearchTarget(pathname);
  const searchPlaceholder = shellSearchPlaceholder(pathname);

  // Leads search is server-driven. Debounce URL updates so typing does not issue one list/summary request per keystroke;
  // submitting the form still applies immediately and Dashboard search still navigates explicitly.
  useEffect(() => {
    // Inside Apex there is no search box here: the address alone decides, so a search from the Apex bar is not wiped.
    if (embedded || searchTarget !== pathname || pathname !== '/sales-crm/leads') return;
    const query = searchQuery.trim();
    if ((searchParams.get('search') ?? '') === query) return;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(searchParams.toString());
      if (query) params.set('search', query); else params.delete('search');
      const next = params.toString();
      router.replace(next ? `${pathname}?${next}` : pathname);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [embedded, pathname, router, searchParams, searchQuery, searchTarget]);

  // The dialog belongs to the person who opened it: a different account on the same screen never sees it.
  const importOwnerId = user?.id ?? '';
  const [leadImportFor, setLeadImportFor] = useState<string | null>(null);
  const leadImportOpen = leadImportFor !== null && leadImportFor === importOwnerId && canImportLeads;
  const setLeadImportOpen = (open: boolean) => setLeadImportFor(open ? importOwnerId : null);
  // Quick Add belongs to the person who opened it, like the import dialog.
  const [quickAddFor, setQuickAddFor] = useState<string | null>(null);
  const quickAddOpen = quickAddFor !== null && quickAddFor === importOwnerId && canQuickAdd;
  const closeQuickAdd = useCallback(() => setQuickAddFor(null), [setQuickAddFor]);
  const profileRef = useRef<HTMLDivElement>(null);
  const profileButtonRef = useRef<HTMLButtonElement>(null);
  const menuItemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const menuId = useId();
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [locationRefresh, setLocationRefresh] = useState<LocationRefreshState>({ status: 'idle', message: '' });
  // Which menu item to focus once the menu is open (set by the key or click that opened it). A ref: it is read by an effect
  // after the menu renders and never drives rendering itself.
  const focusRequest = useRef<'first' | 'last' | null>(null);

  const closeProfile = useCallback((returnFocus: boolean) => {
    setIsProfileOpen(false);
    focusRequest.current = null;
    if (returnFocus) profileButtonRef.current?.focus();
  }, [setIsProfileOpen]);

  // A press outside the account menu closes it; Escape closes it and returns focus to its button.
  useEffect(() => {
    if (!isProfileOpen) return;
    function handleClickOutside(event: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) closeProfile(false);
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') closeProfile(true);
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isProfileOpen, closeProfile]);

  useEffect(() => {
    if (!isProfileOpen || !focusRequest.current) return;
    const items = menuItemRefs.current.filter(Boolean) as HTMLButtonElement[];
    (focusRequest.current === 'last' ? items[items.length - 1] : items[0])?.focus();
    focusRequest.current = null;
  }, [isProfileOpen]);

  const onMenuKeyDown = (event: React.KeyboardEvent) => {
    const items = menuItemRefs.current.filter(Boolean) as HTMLButtonElement[];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const focusAt = (index: number) => { event.preventDefault(); items[(index + items.length) % items.length]?.focus(); };
    if (event.key === 'ArrowDown') focusAt(at + 1);
    else if (event.key === 'ArrowUp') focusAt(at <= 0 ? items.length - 1 : at - 1);
    else if (event.key === 'Home') focusAt(0);
    else if (event.key === 'End') focusAt(items.length - 1);
    else if (event.key === 'Tab') closeProfile(false);
  };

  // Identity belongs here, not authorization. Never expose the entitlement's function/action list in the account label.
  // The position is the Apex-resolved value (/auth/me `position`), never a CRM role label. Blank or missing reads "Position not set".
  const positionLabel = user.position?.trim() || 'Position not set';
  const positionMissing = positionLabel === 'Position not set';

  const refreshLocation = () => {
    const geolocation = globalThis.navigator?.geolocation;
    if (!geolocation?.getCurrentPosition) {
      setLocationRefresh({ status: 'error', message: 'Location is not available in this browser.' });
      return;
    }

    setLocationRefresh({ status: 'loading', message: 'Finding your location…' });
    geolocation.getCurrentPosition(
      (position) => {
        const capturedAt = new Date().toISOString();
        setLocationRefresh({
          status: 'success',
          message: `Location refreshed · accuracy ${Math.round(position.coords.accuracy)} m`,
        });
        // Session-only hand-off for a live consumer on this page. Coordinates are never written to browser storage.
        window.dispatchEvent(new CustomEvent('salescrm:location-refreshed', {
          detail: {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy,
            capturedAt,
          },
        }));
      },
      (error) => setLocationRefresh({ status: 'error', message: locationErrorMessage(error.code) }),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 0 },
    );
  };

  // Find current page info
  const pageKey = isDashboardPath
    ? '/sales-crm/dashboard'
    : Object.keys(PAGE_LABELS).find((key) => pathname === key || pathname.startsWith(`${key}/`));
  const PageIcon = pageKey ? PAGE_ICONS[pageKey] : LayoutDashboard;
  const pageLabel = pageKey ? PAGE_LABELS[pageKey] : 'Dashboard';

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const query = searchQuery.trim();
    if (!query || !searchTarget) return;

    const params = new URLSearchParams(searchTarget === pathname ? searchParams.toString() : '');
    params.set('search', query);
    dispatchSalesCrmShellSearch(searchTarget, query);
    router.push(`${searchTarget}?${params.toString()}`);
  };

  const handleImportClick = () => {
    if (!user || !showImport) return;
    if (importAction === 'database.import') {
      // The Database screen opens its own import dialog after its own permission check.
      window.dispatchEvent(new Event('salescrm:open-database-import'));
    } else {
      setLeadImportOpen(true);
    }
  };

  if (!user) return null;

  // Import, Add LinkedIn Lead and Add Lead, for whichever of them this page and this person have.
  const pageActions = (labelClass: string, addLabelClass = labelClass) => (showAddLead || showImport) && (
    <div className={shell['topbar-actions']}>
      {showImport && (
        <button
          className={`${ui['ui-btn']} ${ui['ui-btn-secondary']} ${ui['ui-btn-sm']} ${shell['topbar-import']}`}
          aria-label={importAction === 'database.import' ? 'Import master data' : 'Import leads'}
          title={importAction === 'database.import' ? 'Import master data' : 'Import leads'}
          onClick={handleImportClick}
        >
          <Import size={16} aria-hidden="true" />
          <span className={labelClass}>Import</span>
        </button>
      )}
      {showAddLead && (
        <button
          className={`${ui['ui-btn']} ${ui['ui-btn-primary']} ${ui['ui-btn-sm']}`}
          aria-label="Add LinkedIn lead"
          title="Add LinkedIn lead"
          onClick={() => router.push('/sales-crm/leads?action=add-linkedin')}
        >
          <Linkedin size={16} aria-hidden="true" />
          <span className={addLabelClass}>Add LinkedIn Lead</span>
        </button>
      )}
      {showAddLead && (
        <button
          className={`${ui['ui-btn']} ${ui['ui-btn-primary']} ${ui['ui-btn-sm']}`}
          aria-label="Add lead"
          title="Add lead"
          onClick={() => router.push('/sales-crm/leads?action=add')}
        >
          <Plus size={16} aria-hidden="true" />
          <span className={addLabelClass}>Add Lead</span>
        </button>
      )}
    </div>
  );

  const leadImportDialog = leadImportOpen && (
    <ImportWorkflowDialog
      key={importOwnerId ?? 'anonymous'}
      id="lead-import"
      title="Import leads"
      subtitle="The server checks every row first. Nothing is saved until you confirm."
      requiredAction="leads.import"
      accept=".csv,text/csv"
      fileHint="CSV file (maximum 5 MB, 1,000 rows)"
      run={(file, dryRun) => salesCrmImportExportApi.leadImport(file, dryRun)}
      loadHistory={() => salesCrmImportExportApi.history('leads')}
      onApplied={() => window.dispatchEvent(new Event('salescrm:leads-imported'))}
      onClose={() => setLeadImportOpen(false)}
    />
  );

  // Inside Apex there is one top bar (owner, 17 Dec 2026): no CRM page has a second bar, search or theme button. A page's own
  // buttons sit in the Apex top bar, before All departments (the slot is PAGE_ACTIONS_SLOT_ID); on tablets and phones, where that
  // bar is full, they stay on the page. The page's name stays for screen readers.
  if (embedded) {
    return (
      <>
        <h1 className="sr-only">{pageLabel}</h1>
        {actionsSlot && createPortal(
          <div className={tokens.salesCrmRoot} data-salescrm-theme={theme} style={{ display: 'contents' }}>{pageActions('hidden min-[1400px]:inline', 'hidden xl:inline')}</div>,
          actionsSlot,
        )}
        {(showAddLead || showImport) && (
          <div className={`${shell['page-actions-row']} ${actionsSlot ? shell['page-actions-row--phone'] : ''}`}>{pageActions('hidden lg:inline')}</div>
        )}
        {leadImportDialog}
      </>
    );
  }

  return (
    <header className={shell.topbar}>
      {/* Mobile hamburger */}
      <button type="button" className={shell['topbar-hamburger']} onClick={onToggleMobile} aria-label="Toggle menu" aria-expanded={mobileOpen} aria-controls={sidebarId}>
        <Menu size={22} />
      </button>

      {/* Page Title */}
      <div className={shell['topbar-left']}>
        <h1 className={shell['topbar-page-title']}>
          {PageIcon && (
            <span className={shell['topbar-page-icon']}>
              <PageIcon size={20} />
            </span>
          )}
          {pageLabel}
        </h1>
      </div>

      {/* Search */}
      <div className={shell['topbar-search']}>
        {searchTarget && searchPlaceholder && (
          <form onSubmit={handleSearch} className={ui['ui-search-wrapper']}>
            <Search size={16} className={ui['ui-search-icon']} />
            <input
              type="search"
              maxLength={200}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder.replace(/[.]{3}$/, '')}
              value={searchQuery}
              onChange={(e) => setSearchDraft({ pathname, value: e.target.value })}
              className={ui['ui-search-input']}
            />
          </form>
        )}
      </div>

      {/* Right section */}
      <div className={shell['topbar-right']}>
        {/* Actions */}
        {pageActions('hidden lg:inline')}

        {/* Quick Add, immediately before the theme and notification controls. */}
        {canQuickAdd && (
          <button
            type="button"
            className={`${ui['ui-btn']} ${ui['ui-btn-primary']} ${ui['ui-btn-sm']} ${shell['topbar-quick-add']}`}
            aria-label="Quick Add"
            title="Quick Add"
            aria-haspopup="dialog"
            onClick={() => setQuickAddFor(importOwnerId)}
          >
            <Plus size={16} aria-hidden="true" />
            <span className="hidden lg:inline">Quick Add</span>
          </button>
        )}

        {greenOn ? (
          // Kept focusable (aria-disabled, not disabled) so the reason is reachable by hover, focus and screen readers.
          <button
            type="button"
            className={shell['topbar-theme-toggle']}
            aria-label="Switch to dark theme"
            aria-disabled="true"
            aria-describedby={greenReasonId}
            title={GREEN_NO_DARK_REASON}
            onClick={(event) => event.preventDefault()}
          >
            <Moon size={18} />
            <span id={greenReasonId} className="sr-only">{GREEN_NO_DARK_REASON}</span>
          </button>
        ) : (
          <button
            className={shell['topbar-theme-toggle']}
            aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
          >
            {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
          </button>
        )}

        {/* The shared notification bell (supplied by the app layer, where the mock bell used to be). */}
        {notificationBell}

        {/* Account menu */}
        <div ref={profileRef} style={{ position: 'relative' }}>
          <button
            ref={profileButtonRef}
            type="button"
            className={shell['topbar-user-info']}
            style={{ background: 'none', border: 'none', cursor: 'pointer' }}
            aria-label="Account menu"
            aria-haspopup="menu"
            aria-expanded={isProfileOpen}
            aria-controls={menuId}
            onClick={() => {
              if (isProfileOpen) { closeProfile(false); return; }
              focusRequest.current = 'first';
              setIsProfileOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') { event.preventDefault(); focusRequest.current = 'first'; setIsProfileOpen(true); }
              else if (event.key === 'ArrowUp') { event.preventDefault(); focusRequest.current = 'last'; setIsProfileOpen(true); }
            }}
          >
            <div className={shell['topbar-user-avatar']} style={{ background: 'var(--color-primary-soft)', color: 'var(--color-primary)' }}>
              {user.name.charAt(0)}
            </div>
            <div className={shell['topbar-user-details']}>
              <span className={shell['topbar-user-name']}>{user.name}</span>
              <span
                className={`${shell['topbar-user-role']} ${positionMissing ? shell['topbar-user-role-muted'] : ''}`}
                title={positionLabel}
              >
                {positionLabel}
              </span>
            </div>
          </button>

          {isProfileOpen && (
            <div className={`${ui['ui-card']} ${shell['topbar-account-menu']}`}>
              <div className={`${ui['ui-card-body']} ${shell['topbar-account-summary']}`}>
                <span className={shell['topbar-account-eyebrow']}>Profile</span>
                <p className={shell['topbar-account-name']}>{user.name}</p>
                <p className={shell['topbar-account-position']} title={positionLabel}>{positionLabel}</p>
              </div>

              <div className={shell['topbar-account-appearance']} aria-label="Appearance">
                <span className={shell['topbar-account-eyebrow']}>Appearance</span>
                <div className={shell['topbar-account-theme-options']}>
                  <button type="button" className={`${ui['ui-btn']} ${ui['ui-btn-sm']} ${theme === 'light' ? ui['ui-btn-primary'] : ui['ui-btn-secondary']}`} onClick={() => setTheme('light')} aria-pressed={theme === 'light'}>
                    <Sun size={16} aria-hidden="true" /> Light
                  </button>
                  <button
                    type="button"
                    className={`${ui['ui-btn']} ${ui['ui-btn-sm']} ${theme === 'dark' ? ui['ui-btn-primary'] : ui['ui-btn-secondary']}`}
                    onClick={() => setTheme('dark')}
                    aria-pressed={theme === 'dark'}
                    disabled={greenOn}
                    aria-describedby={greenOn ? `${greenReasonId}-menu` : undefined}
                  >
                    <Moon size={16} aria-hidden="true" /> Dark
                  </button>
                </div>
                {greenOn && (
                  <p id={`${greenReasonId}-menu`} className={shell['topbar-account-palette-note']}>
                    {GREEN_NO_DARK_REASON}.{' '}
                    <a href="/settings?tab=appearance" onClick={(event) => { event.preventDefault(); closeProfile(false); router.push('/settings?tab=appearance'); }}>
                      Open Display &amp; theme
                    </a>
                  </p>
                )}
              </div>

              <div id={menuId} role="menu" aria-label="Account" onKeyDown={onMenuKeyDown} className={shell['topbar-account-actions']}>
                <button role="menuitem" tabIndex={-1} ref={(el) => { menuItemRefs.current[0] = el; }} className={`${ui['ui-btn']} ${ui['ui-btn-ghost']} ${ui['ui-btn-sm']} ${shell['topbar-menu-item']}`} onClick={() => { closeProfile(false); router.push('/profile'); }}>
                  <User size={16} /> My Profile
                </button>

                <button
                  role="menuitem"
                  tabIndex={-1}
                  ref={(el) => { menuItemRefs.current[1] = el; }}
                  className={`${ui['ui-btn']} ${ui['ui-btn-ghost']} ${ui['ui-btn-sm']} ${shell['topbar-menu-item']}`}
                  onClick={refreshLocation}
                  disabled={locationRefresh.status === 'loading'}
                >
                  <MapPin size={16} /> {locationRefresh.status === 'loading' ? 'Refreshing Location…' : 'Refresh Location'}
                </button>
                {locationRefresh.status !== 'idle' && (
                  <p className={`${shell['topbar-location-status']} ${locationRefresh.status === 'error' ? shell['topbar-location-status--error'] : ''}`} role="status">
                    {locationRefresh.message}
                  </p>
                )}

                <button
                  role="menuitem"
                  tabIndex={-1}
                  ref={(el) => { menuItemRefs.current[2] = el; }}
                  className={`${ui['ui-btn']} ${ui['ui-btn-ghost']} ${ui['ui-btn-sm']} ${shell['topbar-menu-item']}`}
                  onClick={() => {
                    closeProfile(false);
                    if (isDashboardPath) window.dispatchEvent(new Event('salescrm:refresh-dashboard'));
                    else router.push('/sales-crm/dashboard');
                  }}
                >
                  <LayoutDashboard size={16} /> My Dashboards
                </button>

                <button
                  role="menuitem"
                  tabIndex={-1}
                  ref={(el) => { menuItemRefs.current[3] = el; }}
                  className={`${ui['ui-btn']} ${ui['ui-btn-ghost']} ${ui['ui-btn-sm']} ${shell['topbar-menu-item']}`}
                  onClick={() => {
                    closeProfile(false);
                    router.push('/sales-crm/settings');
                  }}
                >
                  <Settings size={16} /> Settings
                </button>

                <button
                  role="menuitem"
                  tabIndex={-1}
                  ref={(el) => { menuItemRefs.current[4] = el; }}
                  className={`${ui['ui-btn']} ${ui['ui-btn-ghost']} ${ui['ui-btn-sm']} ${shell['topbar-menu-item']}`}
                  style={{ color: 'var(--nb-alert-ink)' }}
                  onClick={() => {
                    logout();
                    router.replace('/login');
                  }}
                >
                  <LogOut size={16} /> Log out
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {quickAddOpen && <QuickAdd key={importOwnerId} userId={importOwnerId} onClose={closeQuickAdd} />}

      {leadImportDialog}
    </header>
  );
}
