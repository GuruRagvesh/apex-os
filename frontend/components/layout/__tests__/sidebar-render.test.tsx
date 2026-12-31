// Two React copies in the repo: point the code under test at the root one (same as my-assets.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
/**
 * The real Sidebar wires the groups to the signed-in person, the switches, Sales CRM
 * access and the My assets count. Everything around it is stubbed. Synthetic data only.
 */
const state: { user: any; hr: any; crm: boolean; crmActions: string[] | null; waiting: number | null; path: string; search: string } = { user: null, hr: undefined, crm: false, crmActions: null, waiting: null, path: '/dashboard', search: '' };
jest.mock('../../../store/auth.store', () => ({ useAuthStore: () => ({ user: state.user, logout: jest.fn(), hasHydrated: true }) }));
jest.mock('@apex/sales-crm-shared/api', () => ({
  useSalesCrmAccess: () => ({ refresh: jest.fn(), entitlement: state.crm ? { hasWorkspaceAccess: true, actions: state.crmActions ?? ['crm.workspace.open', 'leads.view', 'clients.view'] } : null }),
  showsSalesCrmWorkspace: () => state.crm,
}));
jest.mock('../../../lib/api', () => ({ workdayApi: { getToday: jest.fn().mockResolvedValue({}) } }));
jest.mock('../../../lib/return-path', () => ({ markDeliberateSignOut: jest.fn() }));
jest.mock('../../insights/use-insights-access', () => ({ useInsightsAccess: () => ({ data: undefined }) }));
jest.mock('../../hr-management/use-hr-access', () => ({ useHrAccess: () => ({ data: state.hr }), useMyAssetsWaitingCount: () => state.waiting }));
jest.mock('../../../../shared/ui/frontend/components/user-avatar', () => ({ UserAvatar: () => null }));
jest.mock('next/navigation', () => ({ usePathname: () => state.path, useSearchParams: () => new URLSearchParams(state.search), useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Sidebar } from '../sidebar';

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as any;
});
beforeEach(() => localStorage.clear());

const show = () => render(<QueryClientProvider client={new QueryClient()}><Sidebar /></QueryClientProvider>);
const groupHeaders = () => screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-expanded')).map((b) => b.textContent).filter((t) => ['HOME', 'BUSINESS', 'WORKFORCE', 'OPERATIONS', 'INTELLIGENCE'].includes(t ?? ''));

it('employee, switches off: HOME and OPERATIONS; Settings is in the profile menu, not the sidebar', () => {
  state.user = { id: 'u-emp', name: 'Asha Example', role: { name: 'EMPLOYEE' } };
  state.hr = undefined; state.crm = false; state.path = '/leave'; state.search = '';
  show();
  expect(groupHeaders()).toEqual(['HOME', 'OPERATIONS']);
  // Leave is opened from My Attendance, which stays lit (owner, 14 Dec 2026).
  expect(screen.getByRole('link', { name: 'My Attendance' })).toHaveAttribute('aria-current', 'page');
  expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument();
});

it('the profile button opens Profile · General settings · Sign out for an employee; Escape closes it', () => {
  state.user = { id: 'u-emp', name: 'Asha Example', role: { name: 'EMPLOYEE' } };
  state.hr = undefined; state.crm = false; state.path = '/dashboard'; state.search = '';
  show();
  const button = screen.getByRole('button', { name: 'Profile and settings' });
  expect(button).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(button);
  expect(button).toHaveAttribute('aria-expanded', 'true');
  const panel = screen.getByRole('region', { name: 'Profile and settings' });
  expect(within(panel).getAllByRole('link').map((a) => a.textContent)).toEqual(['Profile', 'General settings']);
  // One button per group (owner, 14 Dec 2026): General settings opens its first setting; the page lists the rest.
  expect(within(panel).getByRole('link', { name: 'General settings' })).toHaveAttribute('href', '/settings?tab=security');
  expect(within(panel).getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/settings?tab=profile');
  expect(within(panel).queryByText('Team settings')).not.toBeInTheDocument();
  expect(within(panel).queryByText('Organization settings')).not.toBeInTheDocument();
  expect(within(panel).getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('region', { name: 'Profile and settings' })).not.toBeInTheDocument();
  expect(button).toHaveFocus();
});

it('the profile menu adds Team settings for team leads and Organization settings for admins, never Feature switches', () => {
  state.user = { id: 'u-adm', name: 'Ravi Example', role: { name: 'SUPER_ADMIN' } };
  state.hr = undefined; state.crm = false; state.path = '/dashboard'; state.search = '';
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Profile and settings' }));
  const panel = screen.getByRole('region', { name: 'Profile and settings' });
  expect(within(panel).getAllByRole('link').map((a) => a.textContent)).toEqual(['Profile', 'General settings', 'Team settings', 'Organization settings']);
  expect(within(panel).getByRole('link', { name: 'Team settings' })).toHaveAttribute('href', '/settings?tab=team');
  expect(within(panel).getByRole('link', { name: 'Organization settings' })).toHaveAttribute('href', '/settings?tab=company');
  expect(within(panel).queryByRole('link', { name: 'Hierarchy' })).not.toBeInTheDocument();
  expect(within(panel).queryByRole('link', { name: /Feature switches/ })).not.toBeInTheDocument();
});

it('the profile menu adds CRM settings after Team settings, with only the CRM sections the person may open', () => {
  state.user = { id: 'u-mgr', name: 'Maya Example', role: { name: 'MANAGER' } };
  state.hr = undefined; state.crm = true; state.crmActions = ['crm.workspace.open', 'database.view', 'crm.settings.manage']; state.path = '/dashboard'; state.search = '';
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Profile and settings' }));
  const panel = screen.getByRole('region', { name: 'Profile and settings' });
  expect(within(panel).getAllByRole('link').map((a) => a.textContent)).toEqual(['Profile', 'General settings', 'Team settings', 'CRM settings']);
  expect(within(panel).getByRole('link', { name: 'CRM settings' })).toHaveAttribute('href', '/sales-crm/settings?tab=database');
  state.crmActions = null;
});

it('no CRM settings without CRM access, or without a CRM settings action', () => {
  state.user = { id: 'u-mgr', name: 'Maya Example', role: { name: 'MANAGER' } };
  state.hr = undefined; state.crm = false; state.crmActions = null; state.path = '/dashboard'; state.search = '';
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Profile and settings' }));
  expect(within(screen.getByRole('region', { name: 'Profile and settings' })).queryByRole('link', { name: 'CRM settings' })).not.toBeInTheDocument();
});

it('no workspace switcher at the top of the sidebar, whoever is signed in', () => {
  state.user = { id: 'u-adm', name: 'Ravi Example', role: { name: 'ADMIN' } };
  state.hr = undefined; state.crm = true; state.path = '/dashboard'; state.search = '';
  show();
  expect(screen.queryByTitle('Switch workspace')).not.toBeInTheDocument();
  expect(screen.queryByText('Workspaces')).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Sales CRM' })).not.toBeInTheDocument();
});

it('admin with Sales CRM and every switch on: all five sections, the CRM pages it may open, the My assets count', () => {
  state.user = { id: 'u-adm', name: 'Ravi Example', role: { name: 'ADMIN' } };
  state.hr = { visible: true, scope: 'COMPANY', tabs: { people: true, attendance: true, assets: true }, selfService: { myAssets: true }, retireOldPages: true, retireInventory: true };
  state.crm = true; state.waiting = 2; state.path = '/sales-crm/clients/c-1'; state.search = '';
  show();
  expect(groupHeaders()).toEqual(['HOME', 'BUSINESS', 'WORKFORCE', 'OPERATIONS', 'INTELLIGENCE']);
  const business = document.getElementById(screen.getByRole('button', { name: 'BUSINESS' }).getAttribute('aria-controls')!)!;
  expect(within(business).getAllByRole('link').map((a) => a.textContent)).toEqual(['Sales Dashboard', 'Leads', 'Client journey', 'Clients']);
  expect(within(business).getByRole('link', { name: 'Clients' })).toHaveAttribute('aria-current', 'page');
  // One section open at a time: only Business (the current page's section).
  expect(screen.getAllByRole('button', { expanded: true }).map((b) => b.textContent)).toEqual(['BUSINESS', 'Pipeline']); // Pipeline holds the current page
  const intelligence = document.getElementById(screen.getByRole('button', { name: 'INTELLIGENCE' }).getAttribute('aria-controls')!)!;
  expect(within(intelligence).getAllByRole('link', { hidden: true }).map((a) => a.textContent)).toEqual(['People', 'Attendance', 'Assets']);
  expect(screen.queryByRole('link', { name: 'Attendance Console', hidden: true })).not.toBeInTheDocument();
  // APEX HOME is closed here (one section open at a time); the count is still on My assets.
  expect(within(screen.getByRole('link', { name: /Request to HR/, hidden: true })).getByText('2')).toBeInTheDocument();
});

it('HR on /hrms?section=employees: WORKFORCE open with Employees highlighted', () => {
  state.user = { id: 'u-hr', name: 'Mira Example', role: { name: 'EMPLOYEE' }, isHR: true };
  state.hr = undefined; state.crm = false; state.path = '/hrms'; state.search = 'section=employees';
  show();
  expect(screen.getByRole('button', { name: 'WORKFORCE' })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('link', { name: 'Employees' })).toHaveAttribute('aria-current', 'page');
});
