import { salesCrmClientsApi } from '@apex/sales-crm-shared/api';

const mockGet = jest.fn();
jest.mock('@apex/shared-auth', () => ({ api: { get: (...args: unknown[]) => mockGet(...args) }, unwrap: (value: unknown) => value }));
beforeEach(() => mockGet.mockReset().mockResolvedValue([]));

const sentLimit = () => (mockGet.mock.calls.at(-1)?.[1] as { params: { limit?: number } }).params.limit;

describe('client options request (the server accepts a limit of at most 50)', () => {
  it('never sends a limit above 50, whatever the caller asks for', async () => {
    for (const asked of [51, 100, 500, 1_000_000]) {
      await salesCrmClientsApi.options({ limit: asked });
      expect(sentLimit()).toBe(50);
    }
  });
  it('passes through any valid limit unchanged and sends no limit when none was asked for', async () => {
    await salesCrmClientsApi.options({ limit: 50 });
    expect(sentLimit()).toBe(50);
    await salesCrmClientsApi.options({ limit: 25 });
    expect(sentLimit()).toBe(25);
    await salesCrmClientsApi.options({});
    expect(mockGet).toHaveBeenLastCalledWith('/sales-crm/clients/options', { params: {}, signal: undefined });
  });
  it('never sends a limit below 1, and sends only a non-blank search', async () => {
    await salesCrmClientsApi.options({ limit: 0, search: '  ' });
    expect(mockGet).toHaveBeenLastCalledWith('/sales-crm/clients/options', { params: { limit: 1 }, signal: undefined });
    await salesCrmClientsApi.options({ limit: 10, search: 'acme' });
    expect(mockGet).toHaveBeenLastCalledWith('/sales-crm/clients/options', { params: { limit: 10, search: 'acme' }, signal: undefined });
  });
});
