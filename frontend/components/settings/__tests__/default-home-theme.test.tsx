// The "Default home theme" block in Settings > Appearance: Super Admin only, saves on click. Synthetic data only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));

var mockRole = 'SUPER_ADMIN'; // eslint-disable-line no-var
// One user object per role: the screen's effects depend on it, as they do on the real store's stable value.
var mockUsers: Record<string, unknown> = {}; // eslint-disable-line no-var
function mockApi(extra: Record<string, unknown> = {}) { return new Proxy(extra, { get: (t, k: string) => t[k] ?? jest.fn(() => new Promise(() => undefined)) }); }

jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('tab=appearance'), useRouter: () => ({ push: jest.fn(), replace: jest.fn() }), usePathname: () => '/settings' }));
jest.mock('@apex/core-identity', () => ({ useAuthStore: Object.assign(() => ({ user: (mockUsers[mockRole] ??= { id: 'u-1', name: 'Example Person', role: { name: mockRole } }), setUser: jest.fn(), updateUser: jest.fn() }), { getState: () => ({}) }) }));
jest.mock('@/lib/api', () => ({ settingsApi: mockApi({ getHomeTheme: jest.fn(), updateHomeTheme: jest.fn() }), taskTypesApi: mockApi() }));
jest.mock('@apex/core-identity/api', () => ({ authApi: mockApi() }));
jest.mock('@apex/core-users/api', () => ({ usersApi: mockApi() }));
jest.mock('@apex/core-organization-departments/api', () => ({ departmentsApi: mockApi() }));
jest.mock('@apex/shared-auth', () => ({ api: mockApi(), unwrap: (p: unknown) => p }));
jest.mock('@apex/sales-crm-shared/api', () => ({ useSalesCrmAccess: () => ({ entitlement: null }), showsSalesCrmWorkspace: () => false }));

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { settingsApi } from '@/lib/api';
import { SettingsCenter } from '../SettingsCenter';

const getHomeTheme = settingsApi.getHomeTheme as jest.Mock;
const updateHomeTheme = settingsApi.updateHomeTheme as jest.Mock;
const show = (role: string) => {
  mockRole = role;
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><SettingsCenter /></QueryClientProvider>);
};
const card = (name: string) => screen.getByRole('button', { name: `Default home theme: TechnoEdge ${name}` });

beforeEach(() => { getHomeTheme.mockReset().mockResolvedValue({ theme: 'blue' }); updateHomeTheme.mockReset(); });

it('Super Admin sees the saved default and can change it', async () => {
  updateHomeTheme.mockResolvedValue({ theme: 'green' });
  show('SUPER_ADMIN');
  await waitFor(() => expect(card('Blue')).toHaveAttribute('aria-pressed', 'true'));
  fireEvent.click(card('Green'));
  await waitFor(() => expect(card('Green')).toHaveAttribute('aria-pressed', 'true'));
  expect(updateHomeTheme).toHaveBeenCalledWith('green');
  expect(card('Blue')).toHaveAttribute('aria-pressed', 'false');
});

it('offers Dark after Blue and Green, for the home page only', async () => {
  updateHomeTheme.mockResolvedValue({ theme: 'dark' });
  show('SUPER_ADMIN');
  await waitFor(() => expect(card('Blue')).toHaveAttribute('aria-pressed', 'true'));
  expect(screen.getAllByRole('button', { name: /^Default home theme:/ }).map((b) => b.getAttribute('aria-label')!.split(' ').pop())).toEqual(['Blue', 'Green', 'Dark']);
  expect(screen.queryByRole('button', { name: /^TechnoEdge Dark theme/ })).not.toBeInTheDocument();
  fireEvent.click(card('Dark'));
  await waitFor(() => expect(card('Dark')).toHaveAttribute('aria-pressed', 'true'));
  expect(updateHomeTheme).toHaveBeenCalledWith('dark');
});

it('keeps the old choice when saving fails', async () => {
  updateHomeTheme.mockRejectedValue(new Error('offline'));
  show('SUPER_ADMIN');
  await waitFor(() => expect(card('Blue')).toHaveAttribute('aria-pressed', 'true'));
  fireEvent.click(card('Green'));
  await waitFor(() => expect(card('Green')).toBeEnabled());
  expect(card('Blue')).toHaveAttribute('aria-pressed', 'true');
});

it.each(['ADMIN', 'MANAGER', 'EMPLOYEE'])('%s sees the theme choice but not the default home theme', (role) => {
  show(role);
  expect(screen.getByRole('heading', { name: /^Theme/ })).toBeInTheDocument();
  expect(screen.queryByText('Default home theme')).not.toBeInTheDocument();
  expect(getHomeTheme).not.toHaveBeenCalled();
});
