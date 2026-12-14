// Two React copies in the repo: point the code under test at the root one (same as my-assets.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
/**
 * The real Sidebar wires the groups to the signed-in person, the switches, Sales CRM
 * access and the My assets count. Everything around it is stubbed. Synthetic data only.
 */
const state: { user: any; hr: any; crm: boolean; waiting: number | null; path: string; search: string } = { user: null, hr: undefined, crm: false, waiting: null, path: '/dashboard', search: '' };
jest.mock('../../../store/auth.store', () => ({ useAuthStore: () => ({ user: state.user, logout: jest.fn(), hasHydrated: true }) }));
jest.mock('@apex/sales-crm-shared/api', () => ({
  useSalesCrmAccess: () => ({ refresh: jest.fn(), entitlement: state.crm ? { hasWorkspaceAccess: true, actions: ['crm.workspace.open', 'leads.view', 'clients.view'] } : null }),
  showsSalesCrmWorkspace: () => state.crm,
}));
jest.mock('../../../lib/api', () => ({ workdayApi: { getToday: jest.fn().mockResolvedValue({}) } }));
jest.mock('../../../lib/return-path', () => ({ markDeliberateSignOut: jest.fn() }));
jest.mock('../../insights/use-insights-access', () => ({ useInsightsAccess: () => ({ data: undefined }) }));
jest.mock('../../hr-management/use-hr-access', () => ({ useHrAccess: () => ({ data: state.hr }), useMyAssetsWaitingCount: () => state.waiting }));
jest.mock('../../../../shared/ui/frontend/components/user-avatar', () => ({ UserAvatar: () => null }));
jest.mock('next/navigation', () => ({ usePathname: () => state.path, useSearchParams: () => new URLSearchParams(state.search), useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Sidebar } from '../sidebar';

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as any;
});
beforeEach(() => localStorage.clear());

const show = () => render(<QueryClientProvider client={new QueryClient()}><Sidebar /></QueryClientProvider>);
const groupHeaders = () => screen.getAllByRole('button', { expanded: true }).concat(screen.queryAllByRole('button', { expanded: false })).map((b) => b.textContent);

it('employee, switches off: APEX HOME (with Leave and Settings) and APEX OPERATIONS', () => {
  state.user = { id: 'u-emp', name: 'Asha Example', role: { name: 'EMPLOYEE' } };
  state.hr = undefined; state.crm = false; state.path = '/leave'; state.search = '';
  show();
  expect(groupHeaders()).toEqual(['APEX HOME', 'APEX OPERATIONS']);
  expect(screen.getByRole('link', { name: 'Leave' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument();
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
  expect(groupHeaders()).toEqual(['APEX HOME', 'APEX BUSINESS', 'APEX WORKFORCE', 'APEX OPERATIONS', 'APEX INTELLIGENCE']);
  const business = document.getElementById(screen.getByRole('button', { name: 'APEX BUSINESS' }).getAttribute('aria-controls')!)!;
  expect(within(business).getAllByRole('link').map((a) => a.textContent)).toEqual(['Dashboard', 'Leads', 'Clients']);
  expect(within(business).getByRole('link', { name: 'Clients' })).toHaveAttribute('aria-current', 'page');
  const intelligence = document.getElementById(screen.getByRole('button', { name: 'APEX INTELLIGENCE' }).getAttribute('aria-controls')!)!;
  expect(within(intelligence).getByRole('link', { name: 'HR Management' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Attendance Console' })).not.toBeInTheDocument();
  expect(within(screen.getByRole('link', { name: /My assets/ })).getByText('2')).toBeInTheDocument();
});

it('HR on /hrms?section=employees: APEX WORKFORCE open with Employees highlighted', () => {
  state.user = { id: 'u-hr', name: 'Mira Example', role: { name: 'EMPLOYEE' }, isHR: true };
  state.hr = undefined; state.crm = false; state.path = '/hrms'; state.search = 'section=employees';
  localStorage.setItem('apex.sidebar.groups.u-hr', JSON.stringify(['workforce']));
  show();
  expect(screen.getByRole('button', { name: 'APEX WORKFORCE' })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('link', { name: 'Employees' })).toHaveAttribute('aria-current', 'page');
});
