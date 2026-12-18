// Feature switches (owner, 14 Dec 2026): in no menu, but /settings?tab=feature-switches still opens the
// page for a Super Admin, and for nobody else (they get Profile). Synthetic data only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));

var mockState: { role: string; tab: string } = { role: 'SUPER_ADMIN', tab: 'feature-switches' }; // eslint-disable-line no-var
// Every API call stays pending (built inside each mock: jest hoists the mocks above this file's constants).
function mockApi() { return new Proxy({}, { get: () => jest.fn(() => new Promise(() => undefined)) }); }

jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(`tab=${mockState.tab}`), useRouter: () => ({ push: jest.fn(), replace: jest.fn() }), usePathname: () => '/settings' }));
jest.mock('@apex/core-identity', () => ({ useAuthStore: Object.assign(() => ({ user: { id: 'u-1', name: 'Example Person', role: { name: mockState.role } }, setUser: jest.fn(), updateUser: jest.fn() }), { getState: () => ({}) }) }));
jest.mock('@/lib/api', () => ({ settingsApi: mockApi(), taskTypesApi: mockApi() }));
jest.mock('@apex/core-identity/api', () => ({ authApi: mockApi() }));
jest.mock('@apex/core-users/api', () => ({ usersApi: mockApi() }));
jest.mock('@apex/core-organization-departments/api', () => ({ departmentsApi: mockApi() }));
jest.mock('@apex/shared-auth', () => ({ api: mockApi(), unwrap: (p: unknown) => p }));
jest.mock('@apex/sales-crm-shared/api', () => ({ useSalesCrmAccess: () => ({ entitlement: null }), showsSalesCrmWorkspace: () => false }));
jest.mock('@/components/hr-management/FeatureSwitchesSettings', () => ({ FeatureSwitchesSettings: () => <p>FEATURE SWITCHES PAGE</p> }));

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { SettingsCenter } from '../SettingsCenter';

const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><SettingsCenter /></QueryClientProvider>);

it('Super Admin: the page opens by its address, and no menu lists it', () => {
  mockState.role = 'SUPER_ADMIN'; mockState.tab = 'feature-switches';
  show();
  expect(screen.getByText('FEATURE SWITCHES PAGE')).toBeInTheDocument();
  // Settings shows one section per page, with no list of sections beside it (owner, 14 Dec 2026).
  expect(screen.queryByRole('navigation', { name: 'Settings' })).not.toBeInTheDocument();
});

it.each(['ADMIN', 'MANAGER', 'EMPLOYEE'])('%s: the address opens Profile instead', (role) => {
  mockState.role = role; mockState.tab = 'feature-switches';
  show();
  expect(screen.queryByText('FEATURE SWITCHES PAGE')).not.toBeInTheDocument();
  expect(document.getElementById('settings-content')).toBeInTheDocument();
});
