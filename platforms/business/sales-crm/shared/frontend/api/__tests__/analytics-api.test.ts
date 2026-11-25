import { salesCrmAnalyticsApi } from '@apex/sales-crm-shared/api';

const mockGet = jest.fn();
jest.mock('@apex/shared-auth', () => ({ api: { get: (...args: unknown[]) => mockGet(...args) }, unwrap: (value: unknown) => value }));
beforeEach(() => mockGet.mockReset().mockResolvedValue({}));

const filters = { from: '2026-11-01', to: '2026-11-16', ownerId: 'o1', departmentId: 'd1', leadSource: 'Referral', employeeId: 'e1', stages: ['Level 1', 'Level 2'] };

describe('WP-17 analytics API', () => {
  it('sends only the set filters, stages as a comma list, to the Sales CRM routes', async () => {
    await salesCrmAnalyticsApi.overview({ from: '2026-11-01', to: '2026-11-16' });
    expect(mockGet).toHaveBeenLastCalledWith('/sales-crm/analytics/overview', { params: { from: '2026-11-01', to: '2026-11-16' }, signal: undefined });
    await salesCrmAnalyticsApi.managers(filters);
    expect(mockGet).toHaveBeenLastCalledWith('/sales-crm/analytics/managers', { params: { from: '2026-11-01', to: '2026-11-16', ownerId: 'o1', departmentId: 'd1', leadSource: 'Referral', employeeId: 'e1', stages: 'Level 1,Level 2' }, signal: undefined });
    await salesCrmAnalyticsApi.lifecycle(filters);
    expect(mockGet.mock.calls[mockGet.mock.calls.length - 1][0]).toBe('/sales-crm/analytics/lifecycle');
    await salesCrmAnalyticsApi.filterOptions(filters);
    expect(mockGet.mock.calls[mockGet.mock.calls.length - 1][0]).toBe('/sales-crm/analytics/filter-options');
  });

  it('asks for a drill-down by kind and key', async () => {
    await salesCrmAnalyticsApi.drilldown(filters, 'manager', 'p1');
    expect(mockGet).toHaveBeenLastCalledWith('/sales-crm/analytics/drilldown', { params: expect.objectContaining({ kind: 'manager', key: 'p1', from: '2026-11-01' }), signal: undefined });
  });

  it('reads the server file name from the headers while transforming the export response', async () => {
    await salesCrmAnalyticsApi.export(filters);
    const [path, config] = mockGet.mock.calls[0];
    expect(path).toBe('/sales-crm/analytics/export');
    expect(config.responseType).toBe('blob');
    const body = new Blob(['{}']);
    const transform = config.transformResponse[0];
    expect(transform(body, { 'content-disposition': 'attachment; filename="crm-analytics-2026-11-01-to-2026-11-16.json"' })).toEqual({ blob: body, fileName: 'crm-analytics-2026-11-01-to-2026-11-16.json' });
    expect(transform(body, { get: (name: string) => (name === 'content-disposition' ? 'attachment; filename="x.json"' : undefined) }).fileName).toBe('x.json');
    expect(transform(body, { 'content-disposition': 'attachment; filename="../evil name.json"' }).fileName).toBe('crm-analytics-2026-11-01-to-2026-11-16.json');
    expect(transform(body, {}).fileName).toBe('crm-analytics-2026-11-01-to-2026-11-16.json');
  });
});
