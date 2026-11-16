import { salesCrmImportExportApi } from '@apex/sales-crm-shared/api';

const mockGet = jest.fn(); const mockPost = jest.fn();
jest.mock('@apex/shared-auth', () => ({ api: { get: (...args: unknown[]) => mockGet(...args), post: (...args: unknown[]) => mockPost(...args) }, unwrap: (value: unknown) => value }));
beforeEach(() => { mockGet.mockReset(); mockPost.mockReset(); });

describe('WP-15 import and export API', () => {
  it('sends lead and master files only as multipart requests with explicit dry-run mode', async () => {
    const file = new File(['company,poc\nAcme,Jane'], 'leads.csv', { type: 'text/csv' });
    mockPost.mockResolvedValue({ id: 'b1' });
    await salesCrmImportExportApi.leadImport(file, true);
    expect(mockPost).toHaveBeenCalledWith('/sales-crm/imports/leads', expect.any(FormData), { params: { dryRun: true }, headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 });
    const sent = mockPost.mock.calls[0][1] as FormData;
    expect((sent.get('file') as File).name).toBe('leads.csv');
    await salesCrmImportExportApi.masterImport('clients', file, false);
    expect(mockPost).toHaveBeenCalledWith('/sales-crm/imports/master/clients', expect.any(FormData), { params: { dryRun: false }, headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 });
  });

  it('separates lead and master history and requests backend-authorized blob exports', async () => {
    mockGet.mockResolvedValueOnce({ items: [] }); await salesCrmImportExportApi.history('master', 2, 10);
    expect(mockGet).toHaveBeenLastCalledWith('/sales-crm/imports/history/master', { params: { page: 2, pageSize: 10 } });
    mockGet.mockResolvedValueOnce({ blob: new Blob(['x']), fileName: 'ignored' });
    await salesCrmImportExportApi.exportMaster('clients');
    const [path, config] = mockGet.mock.calls[mockGet.mock.calls.length - 1];
    expect(path).toBe('/sales-crm/exports/master/clients');
    expect(config.responseType).toBe('blob');
    // The shared client returns only the body, so the file name is read from the headers inside transformResponse.
    const body = new Blob(['x']);
    expect(config.transformResponse[0](body, { 'content-disposition': 'attachment; filename="clients-2026-11-16.csv"' })).toEqual({ blob: body, fileName: 'clients-2026-11-16.csv' });
    expect(config.transformResponse[0](body, { get: (name: string) => (name === 'content-disposition' ? 'attachment; filename="vendors-2026-11-16.csv"' : undefined) }).fileName).toBe('vendors-2026-11-16.csv');
    expect(config.transformResponse[0](body, { 'content-disposition': 'attachment; filename="../../evil name.csv"' }).fileName).toMatch(/^clients-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(config.transformResponse[0](body, {}).fileName).toMatch(/^clients-\d{4}-\d{2}-\d{2}\.csv$/);
  });
});
