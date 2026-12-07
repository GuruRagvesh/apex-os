import { BadGatewayException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CRM_DOWNLOAD_VALID_SECONDS, UploadsService } from '../../src/modules/platform/uploads/uploads.service';

// Fake credentials that only exist in this test; no network is used (fetch is replaced).
const CONFIG = { CLOUDINARY_CLOUD_NAME: 'testcloud', CLOUDINARY_API_KEY: '123456789012345', CLOUDINARY_API_SECRET: 'fake-secret-for-tests-only' };
const FOLDER = 'apex/sales-crm/requirements/req1';
const referenceOf = (resourceType: string, name: string, format = 'pdf') => `cloudinary:authenticated:${resourceType}:${encodeURIComponent(`${FOLDER}/${name}`)}:${format}`;
const NOW = 1_700_000_000_000;

describe('WP-12 UploadsService.readCrmFile: Cloudinary authenticated download API (no delivery URL)', () => {
  let uploads: UploadsService;
  let fetchMock: jest.Mock;
  const realFetch = (globalThis as any).fetch;
  const bytes = Buffer.from('%PDF-1.4 body');
  const ok = (body: Buffer = bytes) => ({ ok: true, status: 200, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) });
  const failing = (status: number) => ({ ok: false, status, arrayBuffer: async () => Buffer.from('provider detail Invalid Signature') });
  const calledUrl = () => new URL(fetchMock.mock.calls[0][0]);

  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    uploads = new UploadsService({} as any, new ConfigService(CONFIG));
    fetchMock = jest.fn(async () => ok());
    (globalThis as any).fetch = fetchMock;
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
  });
  afterEach(() => { (globalThis as any).fetch = realFetch; jest.restoreAllMocks(); });

  it('returns the stored bytes through the signed, time-limited download API, not the public delivery host', async () => {
    const result = await uploads.readCrmFile(referenceOf('image', 'abc123'));
    expect(Buffer.compare(result, bytes)).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = calledUrl();
    expect(url.hostname).toBe('api.cloudinary.com');
    expect(url.pathname).toBe('/v1_1/testcloud/image/download');
    expect(url.hostname).not.toMatch(/^res\./);
    expect(url.searchParams.get('public_id')).toBe(`${FOLDER}/abc123`);
    expect(url.searchParams.get('type')).toBe('authenticated');
    expect(url.searchParams.get('format')).toBe('pdf');
    expect(url.searchParams.get('signature')).toBeTruthy();
    expect(url.searchParams.get('api_key')).toBe(CONFIG.CLOUDINARY_API_KEY);
  });

  it('the authorization is valid for one minute from the moment of the request, and only then', async () => {
    await uploads.readCrmFile(referenceOf('image', 'abc123'));
    expect(CRM_DOWNLOAD_VALID_SECONDS).toBe(60);
    expect(Number(calledUrl().searchParams.get('expires_at'))).toBe(NOW / 1000 + 60);
    expect(Math.abs(Number(calledUrl().searchParams.get('timestamp')) - Math.floor(new Date().getTime() / 1000))).toBeLessThan(5); // the SDK stamps the request itself
  });

  it('reads a raw (Word or Excel) object, which has no format, with the matching resource type', async () => {
    await uploads.readCrmFile(`cloudinary:authenticated:raw:${encodeURIComponent(`${FOLDER}/doc1`)}:`);
    expect(calledUrl().pathname).toBe('/v1_1/testcloud/raw/download');
    expect(calledUrl().searchParams.has('format')).toBe(false);
  });

  it('a missing object is a 404', async () => {
    fetchMock.mockResolvedValue(failing(404));
    await expect(uploads.readCrmFile(referenceOf('image', 'gone'))).rejects.toBeInstanceOf(NotFoundException);
  });

  it.each([401, 403, 420, 429, 500, 502, 503])('provider status %i (rejected or expired authorization, rate limit, server error) is a generic 503 with no provider detail', async (status) => {
    fetchMock.mockResolvedValue(failing(status));
    const error: any = await uploads.readCrmFile(referenceOf('image', 'abc123')).catch((e) => e);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    const text = JSON.stringify(error.getResponse()) + error.message;
    expect(text).not.toMatch(/signature|provider detail|testcloud|123456789012345|fake-secret|api\.cloudinary|expires_at/i);
  });

  it('a network failure or a timeout is a generic 503', async () => {
    fetchMock.mockRejectedValue(Object.assign(new Error('getaddrinfo ENOTFOUND api.cloudinary.com'), { code: 'ENOTFOUND' }));
    const network: any = await uploads.readCrmFile(referenceOf('image', 'abc123')).catch((e) => e);
    expect(network).toBeInstanceOf(ServiceUnavailableException);
    expect(network.message).not.toMatch(/ENOTFOUND|cloudinary/i);
    fetchMock.mockRejectedValue(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    expect(await uploads.readCrmFile(referenceOf('image', 'abc123')).catch((e) => e)).toBeInstanceOf(ServiceUnavailableException);
  });

  it('passes an abort signal so a slow provider cannot hold the request open', async () => {
    await uploads.readCrmFile(referenceOf('image', 'abc123'));
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it('refuses a body larger than 10 MB', async () => {
    fetchMock.mockResolvedValue(ok(Buffer.alloc(10 * 1024 * 1024 + 1)));
    expect(await uploads.readCrmFile(referenceOf('image', 'abc123')).catch((e) => e)).toBeInstanceOf(ServiceUnavailableException);
  });

  it('is 503 when storage is not configured, and calls nothing', async () => {
    const unconfigured = new UploadsService({} as any, new ConfigService({}));
    expect(await unconfigured.readCrmFile(referenceOf('image', 'abc123')).catch((e) => e)).toBeInstanceOf(ServiceUnavailableException);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['another folder', `cloudinary:authenticated:image:${encodeURIComponent('apex/tickets/t1/abc')}:pdf`],
    ['a traversal', `cloudinary:authenticated:image:${encodeURIComponent(`${FOLDER}/../../secret`)}:pdf`],
    ['a nested path', `cloudinary:authenticated:image:${encodeURIComponent(`${FOLDER}/a/b`)}:pdf`],
    ['a public type', `cloudinary:upload:image:${encodeURIComponent(`${FOLDER}/abc`)}:pdf`],
    ['an unknown resource type', `cloudinary:authenticated:auto:${encodeURIComponent(`${FOLDER}/abc`)}:pdf`],
    ['a web address', 'https://res.cloudinary.com/x/image/upload/abc.pdf'],
    ['nothing', ''],
  ])('refuses a reference that is %s before any request', async (_label, reference) => {
    expect(await uploads.readCrmFile(reference).catch((e) => e)).toBeInstanceOf(BadGatewayException);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never logs or returns the signed address or the credentials', async () => {
    const logs: string[] = [];
    for (const method of ['log', 'warn', 'error', 'info', 'debug'] as const) jest.spyOn(console, method).mockImplementation((...args: unknown[]) => { logs.push(args.map(String).join(' ')); });
    fetchMock.mockResolvedValue(failing(401));
    await uploads.readCrmFile(referenceOf('image', 'abc123')).catch(() => undefined);
    expect(logs.join('\n')).not.toMatch(/api\.cloudinary|signature=|fake-secret|123456789012345/i);
  });
});
