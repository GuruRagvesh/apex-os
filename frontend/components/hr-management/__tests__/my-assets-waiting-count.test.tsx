// Two React copies in the repo: point the code under test at the root one (same as my-assets.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
const get = jest.fn();
jest.mock('@apex/shared-auth', () => ({ api: { get: (...a: unknown[]) => get(...a) }, unwrap: (p: unknown) => p }));
jest.mock('@apex/core-identity', () => ({ useAuthStore: () => ({ user: { id: 'u-1' }, hasHydrated: true }) }));

import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useMyAssetsWaitingCount } from '../use-hr-access';

const wrapper = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

beforeEach(() => get.mockReset());

describe('useMyAssetsWaitingCount (count on the My assets menu item)', () => {
  it('counts the requests waiting for my decision as a manager', async () => {
    get.mockResolvedValue([{ id: 'rq-1' }, { id: 'rq-2' }]);
    const { result } = renderHook(() => useMyAssetsWaitingCount(true), { wrapper: wrapper() });
    await waitFor(() => expect(result.current).toBe(2));
    expect(get).toHaveBeenCalledWith('/asset-tickets/manager-pending');
  });

  it('asks nothing and shows no count while My assets is switched off', () => {
    const { result } = renderHook(() => useMyAssetsWaitingCount(false), { wrapper: wrapper() });
    expect(result.current).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it('shows no count when the request fails (unknown is not 0)', async () => {
    get.mockRejectedValue(new Error('down'));
    const { result } = renderHook(() => useMyAssetsWaitingCount(true), { wrapper: wrapper() });
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(result.current).toBeNull();
  });
});
