import { salesCrmMasterDataApi } from '@apex/sales-crm-shared/api';

const mockGet = jest.fn();
jest.mock('@apex/shared-auth', () => ({ api: { get: (...args: unknown[]) => mockGet(...args) }, unwrap: (value: unknown) => value }));
beforeEach(() => mockGet.mockReset().mockResolvedValue({ collection: 'clients', supported: true, permitted: {}, items: [] }));

describe('Database linked-summary request', () => {
  it('reads the structured, scoped summary from the Sales CRM route for each supported collection and sends nothing else', async () => {
    for (const collection of ['clients', 'trainers', 'vendors'] as const) {
      await salesCrmMasterDataApi.linkedSummary(collection);
      expect(mockGet).toHaveBeenLastCalledWith(`/sales-crm/database/${collection}/linked-summary`, { signal: undefined });
    }
  });
  it('is read-only: it uses GET only', async () => {
    await salesCrmMasterDataApi.linkedSummary('clients');
    expect(mockGet).toHaveBeenCalledTimes(1);
  });
});
