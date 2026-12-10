// Every Assets action must call the EXISTING Inventory endpoint, so the
// server's rules and audit trail are unchanged. These checks pin the URL and
// the body each action sends, and that reads stay on the HR endpoints.
const get = jest.fn();
const post = jest.fn();
const patch = jest.fn();
const del = jest.fn();
jest.mock('@apex/shared-auth', () => ({
  api: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a), patch: (...a: unknown[]) => patch(...a), delete: (...a: unknown[]) => del(...a) },
  unwrap: (p: unknown) => p,
}));

import { EMPTY_FILTERS, assetPhotosApi, assetsApi, photoProblem, uploadPhotos, type AssetsFilters } from '../assets/assets-api';
import { myAssetsApi } from '../assets/my-assets';

const F: AssetsFilters = { ...EMPTY_FILTERS, from: '2026-04', to: '2026-12', departmentId: 'd-1', typeId: '', search: ' lap ' };

beforeEach(() => {
  get.mockReset().mockResolvedValue({});
  post.mockReset().mockResolvedValue({});
  patch.mockReset().mockResolvedValue({});
  del.mockReset().mockResolvedValue({});
});

describe('Assets reads use the HR endpoints', () => {
  it('analytics sends the dates and filters, trimmed, without empty values', async () => {
    await assetsApi.analytics(F);
    expect(get).toHaveBeenCalledWith('/hr-analytics/assets', { params: { from: '2026-04', to: '2026-12', departmentId: 'd-1', search: 'lap' } });
  });
  it('the register carries the dates too (they narrow the items); requests the narrowing filters only', async () => {
    await assetsApi.register(F, 'person', true);
    expect(get).toHaveBeenLastCalledWith('/hr-analytics/assets/register', { params: { from: F.from, to: F.to, departmentId: 'd-1', search: 'lap', view: 'person', attention: '1' } });
    await assetsApi.requests(F);
    expect(get).toHaveBeenLastCalledWith('/hr-analytics/assets/requests', { params: { departmentId: 'd-1', search: 'lap' } });
    await assetsApi.story('a/1');
    expect(get).toHaveBeenLastCalledWith('/hr-analytics/assets/items/a%2F1/story');
  });
});

describe('Assets actions call the Inventory endpoints', () => {
  it('add and edit go to the registry', async () => {
    await assetsApi.addAsset({ assetTypeName: 'TABLET', codePrefix: 'TAB', brandModel: 'Tab X', ownership: 'OWNED', notes: '' });
    expect(post).toHaveBeenCalledWith('/asset-registry', { assetTypeName: 'TABLET', codePrefix: 'TAB', brandModel: 'Tab X', ownership: 'OWNED' });
    await assetsApi.editAsset('a-1', { vendorName: null as unknown as string });
    expect(patch).toHaveBeenCalledWith('/asset-registry/a-1', { vendorName: null });
  });
  it('bulk add goes to /asset-registry/bulk with count and the serial list, empty values dropped', async () => {
    await assetsApi.addAssets({ assetTypeId: 't-1', brand: 'Acme', ownership: 'OWNED', notes: '', count: 2, serialNumbers: ['SN-T-1', 'SN-T-2'] });
    expect(post).toHaveBeenLastCalledWith('/asset-registry/bulk', { assetTypeId: 't-1', brand: 'Acme', ownership: 'OWNED', count: 2, serialNumbers: ['SN-T-1', 'SN-T-2'] });
  });
  it('issue, return, repair and back from repair use /assets/*', async () => {
    await assetsApi.issue({ assetId: 'a-1', employeeId: 'u-1', employeeName: 'Asha Test', fromDate: '2026-12-05', conditionAtIssue: 'Good' });
    expect(post).toHaveBeenLastCalledWith('/assets/allocations', { assetId: 'a-1', employeeId: 'u-1', employeeName: 'Asha Test', fromDate: '2026-12-05', conditionAtIssue: 'Good' });
    await assetsApi.returnItem('al-1', { toDate: '2026-12-05', needsRepair: false, conditionAtReturn: 'Good' });
    expect(post).toHaveBeenLastCalledWith('/assets/allocations/al-1/return', { toDate: '2026-12-05', needsRepair: false, conditionAtReturn: 'Good' });
    await assetsApi.repair({ assetId: 'a-1', brand: 'Dell', issues: 'Screen' });
    expect(post).toHaveBeenLastCalledWith('/assets/repairs', { assetId: 'a-1', brand: 'Dell', issues: 'Screen' });
    await assetsApi.backFromRepair('r-1', '2026-12-05');
    expect(patch).toHaveBeenLastCalledWith('/assets/repairs/r-1', { status: 'COMPLETED', completedDate: '2026-12-05' });
  });
  it('tickets are decided on the ticket; old rows through the request status', async () => {
    await assetsApi.decideTicket('rq-1', { decision: 'REJECTED', reason: 'NOT_IN_STOCK', note: '' });
    expect(post).toHaveBeenLastCalledWith('/asset-tickets/rq-1/decide', { decision: 'REJECTED', reason: 'NOT_IN_STOCK' });
    await assetsApi.decideLegacy('rq-2', 'APPROVED');
    expect(patch).toHaveBeenLastCalledWith('/assets/requests/rq-2', { status: 'APPROVED' });
  });
  it('after approval: Mark ready, then Handed over, on the ticket', async () => {
    await assetsApi.markReady('rq-1');
    expect(post).toHaveBeenLastCalledWith('/asset-tickets/rq-1/ready', {});
    await assetsApi.handedOver('rq 1');
    expect(post).toHaveBeenLastCalledWith('/asset-tickets/rq%201/handed-over', {});
  });
});

describe('My assets uses the self-service endpoints only', () => {
  it('reads own items, requests and forms; raises through the asset ticket', async () => {
    await myAssetsApi.allocations('u-1');
    await myAssetsApi.requests();
    await myAssetsApi.forms();
    expect(get.mock.calls.map((c) => c[0])).toEqual(['/assets/users/u-1/allocations', '/assets/requests/mine', '/asset-forms/mine']);
    await myAssetsApi.raise({ title: 'New asset request', kind: 'NEW', items: [{ assetType: 'LAPTOP', quantity: 1 }] });
    expect(post).toHaveBeenLastCalledWith('/asset-tickets', { title: 'New asset request', kind: 'NEW', items: [{ assetType: 'LAPTOP', quantity: 1 }] });
    expect([...get.mock.calls, ...post.mock.calls].every(([url]) => !String(url).startsWith('/hr-analytics'))).toBe(true);
  });
  it('colleagues to give to, and cancelling with a reason', async () => {
    await myAssetsApi.colleagues();
    expect(get).toHaveBeenLastCalledWith('/asset-tickets/colleagues');
    await myAssetsApi.cancel('rq-1', 'Got one from my team');
    expect(post).toHaveBeenLastCalledWith('/asset-tickets/rq-1/cancel', { reason: 'Got one from my team' });
  });
});

describe('Request photos (Block 7 item 3b)', () => {
  const img = (name: string, type: string, size: number) => new File([new Uint8Array(size)], name, { type });

  it('the client check mirrors the server: JPEG, PNG or WebP, at most 5 MB', () => {
    expect(photoProblem(img('a.jpg', 'image/jpeg', 10))).toBeNull();
    expect(photoProblem(img('a.webp', 'image/webp', 10))).toBeNull();
    expect(photoProblem(img('a.gif', 'image/gif', 10))).toMatch(/JPEG, PNG or WebP/);
    expect(photoProblem(img('a.pdf', 'application/pdf', 10))).toMatch(/JPEG, PNG or WebP/);
    expect(photoProblem({ type: 'image/png', size: 5 * 1024 * 1024 + 1 })).toMatch(/5 MB/);
  });

  it('list, upload (multipart field "file"), remove and download go to the request attachments, authenticated', async () => {
    await assetPhotosApi.list('rq 1');
    expect(get).toHaveBeenLastCalledWith('/asset-tickets/rq%201/attachments');
    const f = img('desk.jpg', 'image/jpeg', 4);
    await assetPhotosApi.upload('rq-1', f);
    const [url, body, config] = post.mock.calls[0];
    expect(url).toBe('/asset-tickets/rq-1/attachments');
    expect(body).toBeInstanceOf(FormData);
    expect((body as FormData).get('file')).toBe(f);
    expect(config).toMatchObject({ headers: { 'Content-Type': 'multipart/form-data' } });
    await assetPhotosApi.remove('rq-1', 'p/1');
    expect(del).toHaveBeenLastCalledWith('/asset-tickets/rq-1/attachments/p%2F1');

    get.mockResolvedValue(new Blob(['x'], { type: 'image/jpeg' }));
    const create = jest.fn(() => 'blob:local');
    const revoke = jest.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    await assetPhotosApi.download('rq-1', { id: 'p-1', fileName: 'desk.jpg' });
    expect(get).toHaveBeenLastCalledWith('/asset-tickets/rq-1/attachments/p-1', { responseType: 'blob' });
    expect(create).toHaveBeenCalled();
    expect(revoke).toHaveBeenCalledWith('blob:local');
  });

  it('uploads one at a time and returns one error line per failed file, never stopping at the first', async () => {
    const upload = jest.fn()
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(Object.assign(new Error('This photo is already on the request.'), { status: 409 }))
      .mockResolvedValueOnce({});
    const files = [img('a.jpg', 'image/jpeg', 1), img('b.jpg', 'image/jpeg', 1), img('c.jpg', 'image/jpeg', 1)];
    await expect(uploadPhotos('rq-1', files, upload)).resolves.toEqual(['b.jpg: This photo is already on the request.']);
    expect(upload.mock.calls.map((c) => [c[0], (c[1] as File).name])).toEqual([['rq-1', 'a.jpg'], ['rq-1', 'b.jpg'], ['rq-1', 'c.jpg']]);
    const failing = jest.fn().mockRejectedValue(new Error('network'));
    await expect(uploadPhotos('rq-1', [files[0]], failing)).resolves.toEqual(['a.jpg: Could not upload this photo. Try again from the ticket.']);
  });
});
