'use client';

// Adapted from intern source (src/app/(protected)/layout.tsx). Uses the
// real intern shell pattern: one <Sidebar> instance whose visibility on
// mobile is handled entirely by shell.module.css (position: fixed +
// transform, driven by the "shell--mobile-open" class), not a duplicated
// Tailwind-only instance. Topbar reads the authenticated user itself via
// the auth adapter (see Topbar.tsx), so no user/role props are threaded
// through here — this keeps the shell's own signature identical to
// intern's ProtectedLayout ({ children }).
//
// Wraps everything in the CRM-local ThemeProvider and applies the theme
// as a data attribute on the .sales-crm-root wrapper only — never on
// document.documentElement/<html>/<body>. Topbar is wrapped in <Suspense>
// because it calls useSearchParams(), which Next.js requires a Suspense
// boundary for.

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Sidebar, { SIDEBAR_ID } from './Sidebar';
import Topbar from './Topbar';
import { ThemeProvider, useTheme } from '../lib/theme';
import { useCrmCanvas } from '../lib/canvas';
import tokens from '../styles/tokens.module.css';
import shell from '../styles/shell.module.css';
import type { CrmEntitlementLike } from '../lib/crm-routes';

const COLLAPSE_KEY = 'salescrm-sidebar-collapsed';

/**
 * How the workspace is framed (owner, 14 Dec 2026).
 * - 'embedded' (the default): the CRM opens inside the main Apex screen. The Apex sidebar lists the CRM pages under
 *   Apex Business, so the CRM's own sidebar, "Back to Apex", menu button, bell and account menu are not shown. It has no
 *   bar, search or theme button either (17 Dec 2026): a page's own Import / Add Lead buttons sit in the Apex top bar.
 * - 'standalone': the old full-page CRM shell (own sidebar and top bar). Kept, not deleted, so it can be switched back.
 */
export type SalesCrmShellLayout = 'embedded' | 'standalone';

interface SalesCrmShellProps {
  children: React.ReactNode;
  /** Backend entitlement: decides which pages the sidebar lists. */
  entitlement?: CrmEntitlementLike | null;
  /**
   * The notification bell, supplied by the app layer (platforms may not import frontend/). Rendered in the Topbar where the
   * bell belongs; the shell opens no socket and knows nothing about notifications.
   */
  notificationBell?: React.ReactNode;
  /** 'embedded' (default): inside the main Apex screen. 'standalone': the old full-page shell. */
  layout?: SalesCrmShellLayout;
}

export default function SalesCrmShell({ children, entitlement = null, notificationBell = null, layout = 'embedded' }: SalesCrmShellProps) {
  return (
    <ThemeProvider lightOnly={layout === 'embedded'}>
      {layout === 'embedded'
        ? <SalesCrmEmbedded>{children}</SalesCrmEmbedded>
        : <SalesCrmShellInner entitlement={entitlement} notificationBell={notificationBell}>{children}</SalesCrmShellInner>}
    </ThemeProvider>
  );
}

/** Inside the main Apex screen: the CRM's theme tokens, with no sidebar, bar or box of its own. */
function SalesCrmEmbedded({ children }: { children: React.ReactNode }) {
  const { theme, palette } = useTheme();
  useCrmCanvas(theme, palette);
  // Every CRM page sits straight on the Apex page, with the same edges and page colour as Apex Home: no box, border or extra
  // padding, also for pages added later (owner, 17 Dec 2026). apex-green-section is the app's marker for pages that follow Green.
  return (
    <div className={`${tokens.salesCrmRoot} ${shell['root--embedded']} apex-green-section`} data-salescrm-theme={theme} data-salescrm-root="" data-salescrm-layout="embedded" suppressHydrationWarning>
      <div className={`${shell.shell} ${shell['shell--embedded']}`}>
        <div className={shell['shell-main']}>
          <Suspense fallback={<div style={{ height: 'var(--topbar-height)' }} />}>
            <Topbar embedded onToggleMobile={() => {}} />
          </Suspense>
          {/* Not a second <main>: the Apex screen already has one. */}
          <div className={shell['shell-content']}>{children}</div>
        </div>
      </div>
    </div>
  );
}

function SalesCrmShellInner({ children, entitlement, notificationBell }: { children: React.ReactNode; entitlement: CrmEntitlementLike | null; notificationBell: React.ReactNode }) {
  const { theme, palette } = useTheme();
  // The page behind the CRM follows the CRM theme while this shell is mounted, and is released when it unmounts.
  useCrmCanvas(theme, palette);
  const [collapsed, setCollapsed] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem(COLLAPSE_KEY) === 'true';
    }
    return false;
  });
  const [mobileOpen, setMobileOpen] = useState(false);

  const toggleCollapse = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem(COLLAPSE_KEY, String(next));
      return next;
    });
  }, []);

  const toggleMobile = useCallback(() => setMobileOpen((prev) => !prev), []);
  const closeMobile = useCallback(() => setMobileOpen(false), []);

  // The mobile navigation drawer (WP-20 S7). While it is open: focus moves to its first link, Tab stays inside it (the page
  // behind the overlay is not reachable), and Escape closes it and returns focus to the menu button that opened it.
  const rootRef = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!mobileOpen) return;
    const root = rootRef.current;
    const sidebar = root?.querySelector<HTMLElement>(`#${SIDEBAR_ID}`);
    menuButton.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const entry = sidebar?.querySelector<HTMLElement>('nav a[href]') ?? sidebar?.querySelector<HTMLElement>('a[href], button:not([disabled])');
    entry?.focus();
    // The drawer turns visible in the same commit, but a browser may still treat it as hidden for this frame and ignore focus();
    // try once more on the next frame if the first attempt did not take.
    let frames = 0;
    let retry = 0;
    const tryAgain = () => {
      if (!sidebar || sidebar.contains(document.activeElement) || frames++ >= 5) return;
      entry?.focus();
      retry = requestAnimationFrame(tryAgain);
    };
    retry = requestAnimationFrame(tryAgain);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !sidebar) return;
      const nodes = Array.from(sidebar.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'));
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (!sidebar.contains(document.activeElement)) { event.preventDefault(); first.focus(); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(retry);
      document.removeEventListener('keydown', onKeyDown);
      // Back to the button that opened the drawer (it is still on the page; a link click navigates away anyway).
      const back = menuButton.current;
      if (back && document.contains(back)) back.focus();
    };
  }, [mobileOpen]);

  const shellClassName = [shell.shell, collapsed ? shell['shell--collapsed'] : '', mobileOpen ? shell['shell--mobile-open'] : '']
    .filter(Boolean)
    .join(' ');

  return (
    <div ref={rootRef} className={tokens.salesCrmRoot} data-salescrm-root="" data-salescrm-theme={theme} suppressHydrationWarning>
      <div className={shellClassName}>
        <Sidebar collapsed={collapsed} onToggleCollapse={toggleCollapse} onNavItemClick={closeMobile} entitlement={entitlement} />
        <div className={shell['sidebar-overlay']} onClick={closeMobile} aria-hidden="true" />
        <div className={shell['shell-main']}>
          <Suspense fallback={<div style={{ height: 'var(--topbar-height)' }} />}>
            <Topbar onToggleMobile={toggleMobile} mobileOpen={mobileOpen} sidebarId={SIDEBAR_ID} notificationBell={notificationBell} />
          </Suspense>
          <main className={shell['shell-content']}>{children}</main>
        </div>
      </div>
    </div>
  );
}
