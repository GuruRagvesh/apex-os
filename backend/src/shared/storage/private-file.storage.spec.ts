/**
 * The shared private file store (leave evidence, asset request photos). Synthetic
 * data only; Cloudinary is mocked, local files go to a temp directory.
 */
const uploadStream = jest.fn();
const destroy = jest.fn();
jest.mock('cloudinary', () => ({
  v2: {
    config: jest.fn(),
    uploader: { upload_stream: (...a: unknown[]) => uploadStream(...a), destroy: (...a: unknown[]) => destroy(...a) },
    url: jest.fn((id: string) => `signed:${id}`),
  },
}));

import { ServiceUnavailableException } from '@nestjs/common';
import { mkdtempSync, existsSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { PrivateFileStorage, safeStoredFileName, sniffImageOrPdf } from './private-file.storage';
import { LeaveEvidenceStorage, safeEvidenceFileName, sniffEvidenceMime } from '../../modules/operations/leave/leave-evidence.storage';

const config = (values: Record<string, string | undefined>) => ({ get: (key: string) => values[key] }) as any;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const CLOUD = { CLOUDINARY_CLOUD_NAME: 'c', CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's', NODE_ENV: 'production' };

describe('PrivateFileStorage', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'apex-private-'));
    uploadStream.mockReset();
    destroy.mockReset().mockResolvedValue({ result: 'ok' });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('fails closed (503) when no store is configured outside development and test', async () => {
    const store = new PrivateFileStorage(config({ NODE_ENV: 'production' }), { folder: 'apex/assets/requests', unconfiguredMessage: 'Photo storage is not configured.' });
    expect(store.isConfigured()).toBe(false);
    await expect(store.upload('u-1', PNG, 'image/png')).rejects.toThrow(new ServiceUnavailableException('Photo storage is not configured.'));
  });

  it('local-private: writes, reads back and removes a file; the key holds no person id', async () => {
    const store = new PrivateFileStorage(config({ NODE_ENV: 'test', ATTENDANCE_PHOTO_LOCAL_DIR: dir }), { folder: 'apex/assets/requests', unconfiguredMessage: 'x' });
    const key = await store.upload('u-1', PNG, 'image/png');
    expect(key).toMatch(/^local-private:[0-9a-f-]+\.png:image%2Fpng$/);
    expect(key).not.toContain('u-1');
    expect(await store.read(key)).toEqual({ content: PNG });
    await store.remove(key);
    expect(existsSync(join(dir, key.split(':')[1]))).toBe(false);
    // Removing again (already gone) does not throw.
    await expect(store.remove(key)).resolves.toBeUndefined();
  });

  it('cloudinary: uploads authenticated into the given folder, and removes by public id', async () => {
    uploadStream.mockImplementation((_opts: any, done: any) => ({ end: () => done(null, { resource_type: 'image', public_id: 'apex/assets/requests/u-1/abc', format: 'png' }) }));
    const store = new PrivateFileStorage(config(CLOUD), { folder: 'apex/assets/requests', unconfiguredMessage: 'x' });
    const key = await store.upload('u-1', PNG, 'image/png');
    expect(uploadStream.mock.calls[0][0]).toMatchObject({ folder: 'apex/assets/requests/u-1', type: 'authenticated', resource_type: 'image', image_metadata: false });
    expect(key).toBe('cloudinary:authenticated:image:apex%2Fassets%2Frequests%2Fu-1%2Fabc:png');
    await store.remove(key);
    expect(destroy).toHaveBeenCalledWith('apex/assets/requests/u-1/abc', { type: 'authenticated', resource_type: 'image', invalidate: true });
  });

  it('sniffs by magic bytes and cleans display names', () => {
    expect(sniffImageOrPdf(PNG)).toBe('image/png');
    expect(sniffImageOrPdf(Buffer.from('MZ fake'))).toBeNull();
    expect(safeStoredFileName('..\\..\\x/"bad"<name>.png', 'image/png', 'photo')).toBe('badname.png');
    expect(safeStoredFileName('', 'image/webp', 'photo')).toBe('photo.webp');
  });
});

describe('LeaveEvidenceStorage keeps its folder, messages and helpers', () => {
  beforeEach(() => uploadStream.mockReset());

  it('uploads into apex/leave/evidence/<userId> (PDF as raw)', async () => {
    uploadStream.mockImplementation((_opts: any, done: any) => ({ end: () => done(null, { resource_type: 'raw', public_id: 'p', format: '' }) }));
    const store = new LeaveEvidenceStorage(config(CLOUD));
    await store.upload('u-7', Buffer.from('%PDF-1.4'), 'application/pdf');
    expect(uploadStream.mock.calls[0][0]).toMatchObject({ folder: 'apex/leave/evidence/u-7', resource_type: 'raw', type: 'authenticated' });
  });

  it('still says the leave request is unaffected when storage is missing', async () => {
    const store = new LeaveEvidenceStorage(config({ NODE_ENV: 'production' }));
    await expect(store.upload('u-7', PNG, 'image/png')).rejects.toThrow(/leave request itself is unaffected/);
  });

  it('the leave helpers behave as before', () => {
    expect(sniffEvidenceMime(Buffer.from('%PDF-1.7'))).toBe('application/pdf');
    expect(safeEvidenceFileName(undefined, 'application/pdf')).toBe('evidence.pdf');
  });
});
