import { test, expect, Page } from '@playwright/test';

/**
 * WP-20 S7: Sales CRM shell accessibility and responsive checks in a real browser (local only).
 *   E-1  no page-level horizontal overflow at 375, 768, 1023 and 1280 px on every CRM route, in the base state and with the
 *        bell panel, the account menu, the import dialog and (on phones) the mobile navigation drawer open
 *   E-2  every interactive control in the Topbar, Sidebar, bell panel, account menu and import dialog is at least 44 x 44 px
 *        at 375, 768 and 1023 px (and the 1024 px boundary keeps the desktop sizes)
 *   E-3  keyboard only: open the bell, move through it, open a notification, open the import dialog, cancel with Escape, and
 *        focus returns to the control that opened each; the mobile drawer opens on Enter, takes focus, traps Tab and closes
 *        on Escape
 *   theme: a stored dark theme is applied after hydration with no hydration warning
 *
 * No backend or database is involved: the production frontend (`next start`) is served on SHELL_BASE_URL and every call to
 * the API origin is answered inside the browser by the stubs below. Real data is therefore NOT exercised (lists are empty);
 * this checks the shell and its popups, not record content.
 *
 *   SHELL_BASE_URL  the running production frontend (default http://localhost:3100)
 *   SHELL_API_ORIGIN the API origin the frontend calls (default http://localhost:3001)
 *   A11Y_CHROMIUM   optional path to a Chromium executable
 */

const BASE = process.env.SHELL_BASE_URL ?? 'http://localhost:3100';
const API_ORIGIN = process.env.SHELL_API_ORIGIN ?? 'http://localhost:3001';
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(BASE) || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(API_ORIGIN)) {
  throw new Error('This spec only runs against a local frontend and a local (stubbed) API origin');
}
if (process.env.A11Y_CHROMIUM) test.use({ launchOptions: { executablePath: process.env.A11Y_CHROMIUM } });

const VIEWPORTS = [
  { name: '375', width: 375, height: 812 },
  { name: '768', width: 768, height: 1024 },
  { name: '1023', width: 1023, height: 768 },
  { name: '1280', width: 1280, height: 800 },
] as const;
const TOUCH_VIEWPORTS = VIEWPORTS.filter((v) => v.width < 1024);

const ROUTES = [
  '/sales-crm/dashboard',
  '/sales-crm/leads',
  '/sales-crm/requirements-sourcing',
  '/sales-crm/deals',
  '/sales-crm/clients',
  '/sales-crm/trainers',
  '/sales-crm/database',
  '/sales-crm/analytics',
  '/sales-crm/settings',
  '/sales-crm/clients/c1',
  '/sales-crm/trainers/t1',
];

const USER = { id: 'u-e2e', email: 'e2e@example.test', name: 'Asha Rao', designation: 'Account Manager', role: { id: 'r1', name: 'EMPLOYEE', level: 4 } };
const ENTITLEMENT = {
  hasWorkspaceAccess: true, status: 'ACTIVE', accessSource: 'EXPLICIT_GRANT', startsAt: null, expiresAt: null,
  functions: ['SALES', 'LEADERSHIP'],
  actions: ['crm.workspace.open', 'leads.view', 'leads.create', 'leads.import', 'requirements.manage', 'sourcing.work', 'deals.work', 'clients.view', 'trainers.view', 'database.view', 'database.import', 'database.manage', 'analytics.view', 'crm.settings.manage', 'crm.audit.view'],
  scope: { level: 'COMPANY', overridden: false }, evaluatedAt: new Date().toISOString(),
};
const NOTIFICATIONS = [
  { id: 'n1', title: 'New lead assigned', message: 'A lead was assigned to you.', isRead: false, createdAt: new Date().toISOString(), entityType: 'sales_crm', entityId: 'l1', link: '/sales-crm/leads?leadId=abc123' },
  { id: 'n2', title: 'Trainer selected', message: 'A trainer was selected for a requirement.', isRead: false, createdAt: new Date().toISOString(), entityType: 'sales_crm', entityId: 'r1', link: '/sales-crm/requirements-sourcing/r1' },
  { id: 'n3', title: 'Older update', message: 'There is an update in Sales CRM.', isRead: true, createdAt: new Date().toISOString(), entityType: 'sales_crm', entityId: 'x', link: 'https://evil.test/phish' },
];

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' };

const META = { mode: 'personal', dateRange: 'all', timezone: 'Asia/Kolkata', rangeStart: null };
/** What each read answers. Valid, empty shapes where a screen needs data to render; 404 or 500 where the contract is heavy. */
function answer(method: string, path: string): { status: number; body: unknown } {
  if (path === '/auth/me') return { status: 200, body: { ...USER, salesCrm: ENTITLEMENT } };
  if (path === '/notifications/unread-count') return { status: 200, body: { count: 2 } };
  if (path === '/notifications') return { status: 200, body: NOTIFICATIONS };
  if (method !== 'GET') return { status: 200, body: {} };
  if (path === '/sales-crm/dashboard/summary') return { status: 200, body: { totalLeads: 0, activeLeads: 0, activeLeadsPercentage: 0, newLeads: 0, conversionRate: 0, convertedLeads: 0, opportunityPipeline: 0, opportunityValue: 0, revenue: 0, requirementsCaptured: { total: 0, new: 0, inProgress: 0, converted: 0 }, activeDeals: { count: 0, value: 0 }, leadFunnel: [], moneyHidden: false, meta: META } };
  if (path === '/sales-crm/dashboard/action-board') return { status: 200, body: { summary: { callsDue: 0, followupsOverdue: 0, followupsDue: 0, meetingsToday: 0, requirementsPending: 0 }, overdueFollowups: [], workList: [], meta: META } };
  if (path === '/sales-crm/dashboard/owner-performance' || path === '/sales-crm/dashboard/needs-attention') return { status: 200, body: [] };
  // The unified Sales Analytics Dashboard (sections contract): an employee with own-scope data and no report filters.
  if (path === '/sales-crm/dashboard/capabilities') return { status: 200, body: { sections: ['dashboard'], filters: false, export: false, import: true, quickAdd: true, scopeLevel: 'OWN' } };
  if (path === '/sales-crm/dashboard/sections/dashboard') {
    const today = new Date().toISOString().slice(0, 10);
    const none = { calls: [], followups: [], meetings: [], requirements: [] };
    return {
      status: 200,
      body: {
        section: 'dashboard', snapshotAt: new Date().toISOString(), scopeLevel: 'OWN', groupBy: 'week', filters: {},
        range: { from: today, to: today, basis: 'lifetime', period: null, month: null },
        data: {
          kpis: { totalLeads: 0, activeLeads: 0, newLeads: 0, requirements: 0, overdueFollowups: 0, leadsWithNoTask: 0 },
          person: { id: USER.id, isSelf: true }, window: { from: today, to: today }, newLeadsWindow: { from: today, to: today },
          actionBoard: { timezone: 'Asia/Kolkata', counts: { calls: 0, followups: 0, meetings: 0, requirements: 0 }, preview: none },
          newLeadsOverTime: [], funnel: [], stageTransitions: [],
        },
      },
    };
  }
  if (path === '/sales-crm/leads/summary') return { status: 200, body: { totalLeads: 0, activeLeads: 0, pendingFollowups: 0, qualifiedLeads: 0 } };
  if (path === '/sales-crm/lead-owners' || path === '/sales-crm/lead-owners/filter-options') return { status: 200, body: [] };
  if (path === '/sales-crm/leads/columns' || path === '/sales-crm/ownership-requests') return { status: 200, body: [] };
  if (path === '/sales-crm/requirements/sourcing') return {
    status: 200,
    body: {
      items: [{
        id: 'r1', code: 'REQ-001', title: 'AWS bootcamp', details: null, priority: 'High', status: 'Pending',
        timeline: null, origin: 'SOURCING', sourcingState: 'SOURCING_MANAGED', category: null, technologies: ['AWS'],
        deliveryMode: null, location: 'Pune', batchSize: 15, numberOfBatches: null, costMode: null,
        trainingDuration: null, customTrainingCategory: null, trainingStartDate: null, trainingEndDate: null,
        requirementBudget: null, commercialValue: null, costPerUnit: null, trainerBudget: null,
        lead: null, client: { id: 'c1', companyName: 'Acme Corp' },
        poc: { id: 'p1', firstName: 'Priya', lastName: 'Shah', email: null, phone: null, designation: null },
        owner: null, sourcingLead: null, createdBy: null, transferredAt: null,
        createdAt: '2026-11-10T08:00:00.000Z', updatedAt: '2026-11-10T08:00:00.000Z',
        trainerCounts: { selected: 1, reviewing: 1, approved: 0, rejected: 0 },
        sourcingStatus: 'Under review', isDelayed: true, hasClientPo: false,
      }],
      total: 1, page: 1, pageSize: 25, view: 'all',
      summary: { unsourcedRequirements: 4, profilesUnderReview: 2, approvedProfiles: 1, delayedRequirements: 1 },
    },
  };
  if (/^\/sales-crm\/database\/(clients|trainers|vendors|service-lines|leads-master)$/.test(path)) return { status: 200, body: { items: [], pagination: { page: 1, pageSize: 100, total: 0, totalPages: 1 } } };
  if (/^\/sales-crm\/(clients|trainers)\/[^/]+/.test(path)) return { status: 404, body: { message: 'Not found' } };
  if (path.startsWith('/sales-crm/analytics') || path.startsWith('/sales-crm/settings') || path.startsWith('/sales-crm/audit')) return { status: 500, body: { message: 'Stubbed: no data in this check' } };
  // Lists and everything else: an empty page that also satisfies the array-shaped readers.
  return { status: 200, body: { items: [], rows: [], data: [], total: 0, page: 1, pageSize: 25, nextCursor: null, hasMore: false } };
}

/** Answers every call to the API origin inside the browser; nothing leaves the machine. */
async function stubApi(page: Page) {
  await page.route(`${API_ORIGIN}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.startsWith('/socket.io')) return route.abort();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const { status, body } = answer(request.method(), url.pathname.replace(/^\/api/, ''));
    return route.fulfill({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
  });
}

async function signIn(page: Page, extra: Record<string, string> = {}) {
  await page.addInitScript(([user, extraEntries]) => {
    localStorage.setItem('apex_token', 'e2e-token');
    localStorage.setItem('apex-auth', JSON.stringify({ state: { user, token: 'e2e-token', isAuthenticated: true }, version: 0 }));
    localStorage.setItem('apex:desktop-notif-prompt-dismissed', 'true');
    for (const [key, value] of Object.entries(extraEntries as Record<string, string>)) localStorage.setItem(key, value);
  }, [USER, extra] as const);
}

async function open(page: Page, route: string) {
  await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.getByRole('banner').waitFor({ state: 'visible', timeout: 30000 });
}

const overflow = (page: Page) => page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth, innerWidth: window.innerWidth }));

/** Every visible interactive control inside `rootSelector`, with its rendered size. */
async function controlSizes(page: Page, rootSelector: string) {
  return page.evaluate((selector) => {
    const roots = Array.from(document.querySelectorAll(selector));
    const out: Array<{ label: string; width: number; height: number }> = [];
    for (const root of roots) {
      for (const el of Array.from(root.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [role="menuitem"], [role="button"]'))) {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        if (style.visibility === 'hidden' || style.display === 'none' || rect.width === 0 || rect.height === 0) continue;
        if (el instanceof HTMLInputElement && (el.type === 'hidden')) continue;
        const label = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
        out.push({ label: `${el.tagName.toLowerCase()}[${label}]`, width: Math.round(rect.width * 10) / 10, height: Math.round(rect.height * 10) / 10 });
      }
    }
    return out;
  }, rootSelector);
}

const tooSmall = (sizes: Array<{ label: string; width: number; height: number }>) => sizes.filter((s) => s.width < 43.5 || s.height < 43.5);

async function openMobileDrawer(page: Page) {
  const hamburger = page.getByRole('button', { name: 'Toggle menu' });
  if (await hamburger.isVisible()) { await hamburger.click(); await expect(hamburger).toHaveAttribute('aria-expanded', 'true'); }
}

test.beforeEach(async ({ page }) => {
  await stubApi(page);
  await signIn(page);
});

test.describe('E-1 no page-level horizontal overflow', () => {
  for (const viewport of VIEWPORTS) {
    test(`${viewport.name}px: every CRM route, with the bell, account menu, import dialog and drawer open`, async ({ page }) => {
      test.setTimeout(240000);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const failures: string[] = [];
      const check = async (route: string, state: string) => {
        const o = await overflow(page);
        if (o.scrollWidth > o.innerWidth || o.bodyScrollWidth > o.innerWidth) failures.push(`${route} [${state}] scrollWidth ${o.scrollWidth} / body ${o.bodyScrollWidth} > ${o.innerWidth}`);
      };
      for (const route of ROUTES) {
        await open(page, route);
        await check(route, 'base');

        const bell = page.getByRole('button', { name: /^Notifications/ });
        await bell.click();
        await expect(page.getByRole('dialog', { name: 'Notifications' })).toBeVisible();
        await check(route, 'bell open');
        await page.keyboard.press('Escape');

        await page.getByRole('button', { name: 'Account menu' }).click();
        await expect(page.getByRole('menu', { name: 'Account' })).toBeVisible();
        await check(route, 'account menu open');
        await page.keyboard.press('Escape');

        const importButton = page.getByRole('button', { name: /^Import (leads|master data)$/ });
        // The Dashboard carries its own Import in its header (Admin / Super Admin), so the top bar offers none there.
        if (route === '/sales-crm/dashboard') await expect(importButton).toHaveCount(0);
        const dashboardImport = page.getByRole('button', { name: 'Import', exact: true });
        if (route.startsWith('/sales-crm/leads') || route === '/sales-crm/dashboard') {
          await (route === '/sales-crm/dashboard' ? dashboardImport : importButton).click();
          await expect(page.getByRole('dialog', { name: 'Import leads' })).toBeVisible();
          await check(route, 'import dialog open');
          await page.keyboard.press('Escape');
        }
        if (viewport.width <= 768) {
          await openMobileDrawer(page);
          await check(route, 'mobile drawer open');
          await page.keyboard.press('Escape');
        }
      }
      expect(failures, failures.join('\n')).toEqual([]);
    });
  }
});

test.describe('E-2 controls are at least 44 x 44 px below 1024 px', () => {
  for (const viewport of TOUCH_VIEWPORTS.concat([{ name: '1023', width: 1023, height: 768 }].filter((v) => !TOUCH_VIEWPORTS.some((t) => t.width === v.width)))) {
    test(`${viewport.name}px: Topbar, Sidebar, bell panel, account menu and import dialog`, async ({ page }) => {
      test.setTimeout(180000);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const small: string[] = [];
      const record = (where: string, sizes: Array<{ label: string; width: number; height: number }>) => {
        for (const s of tooSmall(sizes)) small.push(`${where}: ${s.label} is ${s.width} x ${s.height}`);
      };
      await open(page, '/sales-crm/leads');
      record('topbar', await controlSizes(page, 'header'));

      await openMobileDrawer(page);
      record('sidebar', await controlSizes(page, 'aside'));
      if (viewport.width <= 768) await page.keyboard.press('Escape');

      await page.getByRole('button', { name: /^Notifications/ }).click();
      record('bell panel', await controlSizes(page, '[role="dialog"][aria-labelledby]'));
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'Account menu' }).click();
      record('account menu', await controlSizes(page, '[role="menu"]'));
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'Import leads' }).click();
      await expect(page.getByRole('dialog', { name: 'Import leads' })).toBeVisible();
      record('import dialog', await controlSizes(page, '[role="dialog"][aria-modal="true"]'));
      expect(small, small.join('\n')).toEqual([]);
    });
  }

  test('at 1024 px and above the desktop sizes apply (the boundary is exactly 1023/1024)', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await open(page, '/sales-crm/leads');
    const theme = page.getByRole('button', { name: /Switch to (dark|light) theme/ });
    const box = await theme.boundingBox();
    expect(Math.round(box!.width)).toBe(36);
    await page.setViewportSize({ width: 1023, height: 768 });
    await expect.poll(async () => Math.round((await theme.boundingBox())!.width)).toBe(44);
  });
});

test.describe('E-3 keyboard only', () => {
  test('1280px: bell, notification, import dialog; Escape returns focus every time', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, '/sales-crm/leads');

    const bell = page.getByRole('button', { name: /^Notifications/ });
    await bell.focus();
    await page.keyboard.press('Enter');
    const panel = page.getByRole('dialog', { name: 'Notifications' });
    await expect(panel).toBeVisible();
    await expect(bell).toHaveAttribute('aria-expanded', 'true');
    // Tab reaches the controls and rows inside the panel
    await page.keyboard.press('Tab');
    await expect(panel.locator(':focus')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(bell).toBeFocused();

    // open a notification from the keyboard: a safe CRM target is followed, the panel closes
    await page.keyboard.press('Enter');
    const row = panel.getByRole('button', { name: /New lead assigned/ });
    await row.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/sales-crm\/leads\?leadId=abc123/);
    await expect(panel).toBeHidden();

    // an unsafe stored link falls back to the workspace home
    await bell.focus();
    await page.keyboard.press('Enter');
    await panel.getByRole('button', { name: /Older update/ }).focus();
    await page.keyboard.press('Space');
    // The Dashboard writes its open section into the address once it loads.
    await expect(page).toHaveURL(/\/sales-crm(\/dashboard)?(\?section=dashboard)?$/);

    // import dialog: open, Tab stays inside, Escape closes, focus returns to Import
    await open(page, '/sales-crm/leads');
    const importButton = page.getByRole('button', { name: 'Import leads' });
    await importButton.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Import leads' });
    await expect(dialog).toBeVisible();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Shift+Tab');
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(importButton).toBeFocused();
  });

  test('1280px: account menu from the keyboard', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, '/sales-crm/leads');
    const button = page.getByRole('button', { name: 'Account menu' });
    await button.focus();
    await page.keyboard.press('ArrowDown');
    const items = page.getByRole('menuitem');
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('End');
    await expect(items.last()).toBeFocused();
    await page.keyboard.press('Home');
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(button).toBeFocused();
  });

  test('375px: the mobile drawer opens on Enter, takes focus, traps Tab, closes on Escape; closed links are not focusable', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await open(page, '/sales-crm/leads');
    const hamburger = page.getByRole('button', { name: 'Toggle menu' });
    await expect(hamburger).toHaveAttribute('aria-expanded', 'false');
    await expect(hamburger).toHaveAttribute('aria-controls', 'sales-crm-sidebar');
    // closed: the off-screen links are out of the tab order
    expect(await page.evaluate(() => getComputedStyle(document.getElementById('sales-crm-sidebar')!).visibility)).toBe('hidden');

    await hamburger.focus();
    await page.keyboard.press('Enter');
    await expect(hamburger).toHaveAttribute('aria-expanded', 'true');
    const drawer = page.locator('#sales-crm-sidebar');
    // Focus lands on the first navigation link (Back to Apex sits above the nav and is reached with Shift+Tab).
    await expect(drawer.locator('nav').getByRole('link').first()).toBeFocused();
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press('Tab');
      expect(await drawer.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Shift+Tab');
    expect(await drawer.evaluate((el) => el.contains(document.activeElement))).toBe(true);

    await page.keyboard.press('Escape');
    await expect(hamburger).toHaveAttribute('aria-expanded', 'false');
    await expect(hamburger).toBeFocused();
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.getElementById('sales-crm-sidebar')!).visibility)).toBe('hidden');
  });

  test('375px: the overlay closes the drawer too (pointer), and a nav link click closes it', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await open(page, '/sales-crm/leads');
    const hamburger = page.getByRole('button', { name: 'Toggle menu' });
    await hamburger.click();
    await page.mouse.click(360, 400); // the overlay area to the right of the 260px drawer
    await expect(hamburger).toHaveAttribute('aria-expanded', 'false');
    await hamburger.click();
    await page.locator('#sales-crm-sidebar').getByRole('link', { name: 'Deals' }).click();
    await expect(hamburger).toHaveAttribute('aria-expanded', 'false');
  });
});

test.describe('theme', () => {
  test('a stored dark theme is applied after hydration with no hydration warning', async ({ page }) => {
    await signIn(page, { 'salescrm-theme': 'dark' });
    const problems: string[] = [];
    page.on('console', (message) => { if (['error', 'warning'].includes(message.type()) && /hydrat|did not match|mismatch/i.test(message.text())) problems.push(message.text()); });
    page.on('pageerror', (error) => { if (/hydrat|did not match|mismatch/i.test(error.message)) problems.push(error.message); });
    await open(page, '/sales-crm/leads');
    await expect(page.locator('[data-salescrm-theme]').first()).toHaveAttribute('data-salescrm-theme', 'dark');
    expect(problems).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.hasAttribute('data-salescrm-theme'))).toBe(false);
  });

  test('with nothing stored the theme follows the system preference', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await open(page, '/sales-crm/leads');
    await expect(page.locator('[data-salescrm-theme]').first()).toHaveAttribute('data-salescrm-theme', 'dark');
  });
});

test.describe('WP-21A S2 familiar shell smoke', () => {
  test('Pipeline expands to the canonical Clients route on desktop and mobile', async ({ page }) => {
    for (const viewport of [{ width: 1280, height: 800 }, { width: 375, height: 812 }]) {
      await page.setViewportSize(viewport);
      await open(page, '/sales-crm/clients');
      if (viewport.width <= 768) await openMobileDrawer(page);
      const sidebar = page.locator('#sales-crm-sidebar');
      const pipeline = sidebar.getByRole('button', { name: 'Pipeline' });
      const clients = sidebar.getByRole('link', { name: 'Clients' });
      // Pipeline starts collapsed on every page, the Clients page included; the person expands it when needed.
      await expect(pipeline).toHaveAttribute('aria-expanded', 'false');
      await expect(clients).toBeHidden();
      await pipeline.click();
      await expect(pipeline).toHaveAttribute('aria-expanded', 'true');
      await expect(clients).toBeVisible();
      await expect(clients).toHaveAttribute('href', '/sales-crm/clients');
      await expect(clients).toHaveAttribute('aria-current', 'page');
      await pipeline.click();
      await expect(pipeline).toHaveAttribute('aria-expanded', 'false');
      await expect(clients).toBeHidden();
      await pipeline.click();
      await expect(clients).toBeVisible();
      const o = await overflow(page);
      expect(o.scrollWidth).toBeLessThanOrEqual(o.innerWidth);
    }
  });

  test('visible shell searches update the URL and the real page filter', async ({ page }) => {
    const cases = [
      { route: '/sales-crm/clients', label: 'Search clients', pageSearch: 'Search clients' },
      { route: '/sales-crm/trainers', label: 'Search trainers and skills', pageSearch: 'Search' },
      { route: '/sales-crm/deals', label: 'Search deals, companies', pageSearch: 'Search' },
      { route: '/sales-crm/requirements-sourcing', label: 'Search requirements', pageSearch: 'Search' },
    ];
    for (const item of cases) {
      await open(page, item.route);
      const topbarSearch = page.getByRole('banner').getByRole('searchbox', { name: item.label });
      await topbarSearch.fill('Acme India');
      await topbarSearch.press('Enter');
      await expect(page).toHaveURL(new RegExp(`${item.route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\?.*search=Acme\\+India`));
      await expect(page.getByRole('main').getByRole('searchbox', { name: item.pageSearch }).first()).toHaveValue('Acme India');
    }

    await open(page, '/sales-crm/database');
    const databaseSearch = page.getByRole('banner').getByRole('searchbox', { name: 'Search database records' });
    await databaseSearch.fill('Acme India');
    await databaseSearch.press('Enter');
    await expect(page).toHaveURL(/\/sales-crm\/database\?search=Acme\+India$/);
    await expect(page.getByRole('main').locator('input[placeholder^="Search "]').first()).toHaveValue('Acme India');

    await open(page, '/sales-crm/dashboard');
    const dashboardSearch = page.getByRole('banner').getByRole('searchbox', { name: 'Search leads, deals, companies' });
    await dashboardSearch.fill('Zenith');
    await dashboardSearch.press('Enter');
    await expect(page).toHaveURL(/\/sales-crm\/leads\?search=Zenith$/);
  });

  test('unsupported and detail pages do not expose a decorative shell search', async ({ page }) => {
    for (const route of ['/sales-crm/settings', '/sales-crm/clients/c1', '/sales-crm/trainers/t1']) {
      await open(page, route);
      await expect(page.getByRole('banner').getByRole('searchbox')).toHaveCount(0);
    }
    // The old Analytics address is no longer a page of its own: it opens the matching Sales Analytics Dashboard section.
    await open(page, '/sales-crm/analytics');
    await expect(page).toHaveURL(/\/sales-crm(\/dashboard)?\?section=[a-z-]+/);
  });
});

test.describe('WP-21A S3 familiar Leads placement', () => {
  test('the KPIs lead the page (no ownership pipeline panel) and the three header entries are present once', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, '/sales-crm/leads');

    // The standalone ownership approval panel was retired from the Leads page; approvals live in the approval flow.
    await expect(page.getByText('Total Leads', { exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: /ownership approval pipeline/i })).toHaveCount(0);

    await expect(page.getByRole('button', { name: 'Import leads' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Add LinkedIn lead' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Add lead', exact: true })).toHaveCount(1);

    await page.getByRole('button', { name: 'Add LinkedIn lead' }).click();
    await expect(page).toHaveURL(/\/sales-crm\/leads\?action=add-linkedin$/);
  });
});

test.describe('WP-21A S4 familiar sourcing workflow', () => {
  test('four scoped figures lead into the dense table while the card view remains available', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, '/sales-crm/requirements-sourcing');

    const summary = page.getByRole('region', { name: 'Sourcing summary' });
    await expect(summary.getByRole('button', { name: /Unsourced Requirements.*4/ })).toBeVisible();
    await expect(summary.getByRole('button', { name: /Profiles Under Review.*2/ })).toBeVisible();
    await expect(summary.getByRole('button', { name: /Approved Profiles.*1/ })).toBeVisible();
    await expect(summary.getByRole('button', { name: /Delayed Requirements.*1/ })).toBeVisible();

    await expect(page.getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true');
    for (const heading of ['Requirement', 'Client / POC', 'Trainer selection', 'PO', 'Status', 'Decision']) {
      await expect(page.getByRole('columnheader', { name: heading, exact: true })).toBeVisible();
    }
    await expect(page.getByRole('link', { name: '2 profiles' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Upload PO' })).toBeVisible();
    await expect(page.getByRole('table').getByText('Delayed', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Review' })).toBeVisible();

    await page.getByRole('button', { name: 'Cards' }).click();
    await expect(page.getByRole('button', { name: 'Cards' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Selected 1')).toBeVisible();
    // A withheld budget is masked, never shown and never zero.
    await expect(page.getByRole('img', { name: 'Protected information' })).toBeVisible();

    await summary.getByRole('button', { name: /Delayed Requirements.*1/ }).click();
    await expect(page.getByLabel('Status')).toHaveValue('delayed');
  });

  test('the restored summary and table remain contained on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await open(page, '/sales-crm/requirements-sourcing');
    await expect(page.getByRole('region', { name: 'Sourcing summary' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Upload PO' })).toBeVisible();
    const o = await overflow(page);
    expect(o.scrollWidth).toBeLessThanOrEqual(o.innerWidth);
    expect(o.bodyScrollWidth).toBeLessThanOrEqual(o.innerWidth);
  });
});

test.describe('WP-21A S5 familiar Settings navigation', () => {
  test('familiar searchable labels point to canonical Apex-owned account and import screens', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, '/sales-crm/settings');

    await expect(page.getByRole('heading', { name: 'Settings & Administration' })).toBeVisible();
    const settingsNav = page.getByRole('navigation', { name: 'Settings sections' });
    for (const label of ['Profile', 'Activity Logs', 'Integrations', 'Import Data', 'Advanced Configuration', 'Communication Templates']) {
      await expect(settingsNav.getByRole('button', { name: label })).toBeVisible();
    }
    await expect(settingsNav.getByRole('button', { name: 'User Management' })).toHaveCount(0);
    await expect(settingsNav.getByRole('button', { name: 'Role Permissions' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Open My Profile' })).toHaveAttribute('href', '/profile');
    await expect(page.getByRole('link', { name: 'Open Password Settings' })).toHaveAttribute('href', '/settings?tab=security');

    const search = page.getByRole('searchbox', { name: 'Search settings' });
    await search.fill('communication');
    await expect(settingsNav.getByRole('button')).toHaveCount(1);
    await expect(settingsNav.getByRole('button', { name: 'Communication Templates' })).toBeVisible();
    await search.fill('');
    await settingsNav.getByRole('button', { name: 'Import Data' }).click();
    await expect(page.getByRole('link', { name: 'Open Import Data' })).toHaveAttribute('href', '/sales-crm/database');
  });

  test('Settings navigation remains contained and touch-sized on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await open(page, '/sales-crm/settings');
    const settingsNav = page.getByRole('navigation', { name: 'Settings sections' });
    const sizes = await controlSizes(page, 'nav[aria-label="Settings sections"]');
    expect(tooSmall(sizes)).toEqual([]);
    const o = await overflow(page);
    expect(o.scrollWidth).toBeLessThanOrEqual(o.innerWidth);
    expect(o.bodyScrollWidth).toBeLessThanOrEqual(o.innerWidth);
    await expect(settingsNav.getByRole('button', { name: 'Profile' })).toBeVisible();
  });
});
