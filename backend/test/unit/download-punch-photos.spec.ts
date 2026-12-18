import { createHash } from 'crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { REPO_ROOT, downloadOne, isInsideRepo, manifestCsv, relativePathFor, runDownload } from '../../scripts/backup/download-punch-photos';

/** Copying every punch photo to the owner's computer (18 Dec 2026). Cloudinary is faked; bytes are synthetic. */
const bytes = Buffer.from('photo-bytes');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const photo = (over: any = {}) => ({ id: 'p1', objectKey: 'cloudinary:authenticated:image:apex%2Fx:jpg', sha256: sha(bytes), byteSize: bytes.length, receivedAt: new Date('2026-12-05T04:00:00Z'), ...over });
const deps = (over: any = {}) => {
  const calls: string[] = [];
  return { calls, deps: { signedUrlFor: () => 'https://signed', download: async (_u: string, dest: string) => { calls.push('download'); writeFileSync(dest, over.bytes ?? bytes); }, localDirectory: over.localDirectory ?? tmpdir(), ...over.deps } };
};
const out = () => mkdtempSync(join(tmpdir(), 'photos-'));

describe('download-punch-photos', () => {
  it('files go to <yyyy>/<mm>/<photoId>.<format>', () => {
    expect(relativePathFor(photo())).toBe('2026/12/p1.jpg');
    expect(relativePathFor(photo({ objectKey: 'local-private:ab-12.png:image%2Fpng' }))).toBe('2026/12/p1.png');
  });

  it('refuses a folder inside the repository', async () => {
    expect(isInsideRepo(join(REPO_ROOT, 'backups'))).toBe(true);
    expect(isInsideRepo(REPO_ROOT)).toBe(true);
    expect(isInsideRepo(join(REPO_ROOT, '..', 'apex-photo-backup'))).toBe(false);
    await expect(runDownload(async () => [], join(REPO_ROOT, 'x'), deps().deps, null, () => undefined)).rejects.toThrow('outside the repository');
  });

  it('downloads, checks the hash, and skips it on the next run', async () => {
    const dir = out();
    const first = deps();
    expect((await downloadOne(photo(), dir, first.deps)).status).toBe('DOWNLOADED');
    expect(readFileSync(join(dir, '2026', '12', 'p1.jpg'))).toEqual(bytes);
    expect(existsSync(join(dir, '2026', '12', 'p1.jpg.part'))).toBe(false);
    const second = deps();
    expect((await downloadOne(photo(), dir, second.deps)).status).toBe('ALREADY_PRESENT');
    expect(second.calls).toEqual([]);
  });

  it('keeps but marks a file that differs from the recorded hash', async () => {
    expect((await downloadOne(photo(), out(), deps({ bytes: Buffer.from('other') }).deps)).status).toBe('HASH_MISMATCH');
  });

  it('a missing Cloudinary asset is SOURCE_NOT_FOUND; local photos are copied when present', async () => {
    const missing = deps({ deps: { download: async () => { throw new Error('HTTP 404'); } } });
    expect((await downloadOne(photo(), out(), missing.deps)).status).toBe('SOURCE_NOT_FOUND');
    const local = mkdtempSync(join(tmpdir(), 'local-'));
    writeFileSync(join(local, 'ab-12.jpg'), bytes);
    expect((await downloadOne(photo({ objectKey: 'local-private:ab-12.jpg:image%2Fjpeg' }), out(), deps({ localDirectory: local }).deps)).status).toBe('LOCAL_COPIED');
    expect((await downloadOne(photo({ objectKey: 'local-private:zz-99.jpg:image%2Fjpeg' }), out(), deps({ localDirectory: local }).deps)).status).toBe('LOCAL_NOT_FOUND');
  });

  it('writes a manifest with ids, hashes and statuses only', async () => {
    const dir = out();
    const pages = [[photo(), photo({ id: 'p2', receivedAt: new Date('2026-12-06T04:00:00Z') })], []];
    const lines: string[] = [];
    await runDownload(async () => pages.shift() ?? [], dir, deps().deps, null, (l) => lines.push(l));
    const csv = readFileSync(join(dir, 'manifest.csv'), 'utf8');
    expect(csv.split('\n')[0]).toBe('photoId,receivedAt,byteSize,sha256,file,status');
    expect(csv).toContain(`p2,2026-12-06T04:00:00.000Z,${bytes.length},${sha(bytes)},2026/12/p2.jpg,DOWNLOADED`);
    expect(csv + lines.join(' ')).not.toMatch(/https?:|cloudinary:/);
    expect(manifestCsv([])).toBe('photoId,receivedAt,byteSize,sha256,file,status\n');
  });
});
