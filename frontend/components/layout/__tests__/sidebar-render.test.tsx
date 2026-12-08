// Two React copies in the repo: point the code under test at the root one (same as my-assets.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
/**
 * The real Sidebar wires the groups to the signed-in person, the switches, Sales CRM
 * access and the My assets count. Everything around it is stubbed. Synthetic data only.
 */
const state: { user: any; hr: any; crm: boolean; waiting: number | null; path: string } = { user: null, hr: undefined, crm: false, waiting: null, path: '/dashboard' };
jest.mock('../../../store/auth.store', () => ({ useAuthStore: () => ({ user: state.user, logout: jest.fn(), hasHydrated: true }) }));
jest.mock('@apex/sales-crm-shared/api', () => ({ useSalesCrmAccess: () => ({ refresh: jest.fn() }), showsSalesCrmWorkspace: () => state.crm }));
jest.mock('../../../lib/api', () => ({ workdayApi: { getToday: jest.fn().mockResolvedValue({}) } }));
jest.mock('../../../lib/return-path', () => ({ markDeliberateSignOut: jest.fn() }));
jest.mock('../../insights/use-insights-access', () => ({ useInsightsAccess: () => ({ data: undefined }) }));
jest.mock('../../hr-management/use-hr-access', () => ({ useHrAccess: () => ({ data: state.hr }), useMyAssetsWaitingCount: () => state.waiting }));
jest.mock('../../../../shared/ui/frontend/components/user-avatar', () => ({ UserAvatar: () => null }));
jest.mock('next/navigation', () => ({ usePathname: () => state.path, useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Sidebar } from '../sidebar';

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as any;
});
beforeEach(() => localStorage.clear());

const show = () => render(<QueryClientProvider client={new QueryClient()}><Sidebar /></QueryClientProvider>);
const groupHeaders = () => screen.getAllByRole('button', { expanded: true }).concat(screen.queryAllByRole('button', { expanded: false })).map((b) => b.textContent);

it('employee, switches off: MAIN and MY WORK (with Leave), Settings at the bottom', () => {
  state.user = { id: 'u-emp', name: 'Asha Example', role: { name: 'EMPLOYEE' } };
  state.hr = undefined; state.crm = false; state.path = '/leave';
  show();
  expect(groupHeaders()).toEqual(['MAIN', 'MY WORK']);
  expect(screen.getByRole('link', { name: 'Leave' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument();
});

it('admin with Sales CRM and every switch on: HR Management under ANALYTICS, SALES, the My assets count', () => {
  state.user = { id: 'u-adm', name: 'Ravi Example', role: { name: 'ADMIN' } };
  state.hr = { visible: true, scope: 'COMPANY', tabs: { people: true, attendance: true, assets: true }, selfService: { myAssets: true }, retireOldPages: true, retireInventory: true };
  state.crm = true; state.waiting = 2; state.path = '/dashboard';
  show();
  expect(groupHeaders()).toEqual(['MAIN', 'MY WORK', 'ANALYTICS', 'SALES', 'ADMIN']);
  const analytics = document.getElementById(screen.getByRole('button', { name: 'ANALYTICS' }).getAttribute('aria-controls')!)!;
  expect(within(analytics).getByRole('link', { name: 'HR Management' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Attendance Console' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Inventory Management' })).not.toBeInTheDocument();
  expect(within(screen.getByRole('link', { name: /My assets/ })).getByText('2')).toBeInTheDocument();
});
