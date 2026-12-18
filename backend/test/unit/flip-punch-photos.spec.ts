import { createHash } from 'crypto';
import { CANDIDATE_WHERE, FlipCopier, copyOne, flippedPublicId, parseCloudinaryKey, run } from '../../scripts/attendance/flip-punch-photos';

/**
 * The one-off job that makes flipped copies of older punch photos in Cloudinary (owner, 18 Dec 2026).
 * The original is never touched; the copy's reference goes in displayObjectKey. Cloudinary is faked.
 */
const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const key = (id: string) => `cloudinary:authenticated:image:${encodeURIComponent(`apex/attendance/punch/u1/${id}`)}:jpg`;
const flippedBytes = Buffer.from('flipped');

function fakeCopier(opts: { existing?: Buffer; badMd5?: boolean } = {}) {
  const calls: string[] = [];
  const copier: FlipCopier = {
    flippedBytes: async () => { calls.push('flip'); return flippedBytes; },
    existingCopy: async () => { calls.push('check'); return opts.existing ?? null; },
    uploadCopy: async (ref, bytes) => { calls.push('upload'); return { publicId: ref.publicId, format: 'jpg', md5: opts.badMd5 ? 'x' : md5(bytes) }; },
  };
  return { copier, calls };
}

function fakePrisma(photos: Array<{ id: string; objectKey: string }>) {
  const updates: any[] = [];
  const left = () => photos.filter((p) => !updates.some((u) => u.where.id === p.id));
  const prisma: any = {
    updates,
    attendancePunchPhoto: {
      count: jest.fn(async ({ where }: any) => {
        if (where.objectKey?.startsWith === 'cloudinary:') return left().filter((p) => p.objectKey.startsWith('cloudinary:')).length;
        if (where.objectKey?.startsWith === 'local-private:') return left().filter((p) => p.objectKey.startsWith('local-private:')).length;
        return 0;
      }),
      findMany: jest.fn(async ({ take }: any) => left().filter((p) => p.objectKey.startsWith('cloudinary:')).slice(0, take)),
      update: jest.fn(async (u: any) => { updates.push(u); return u; }),
    },
  };
  return prisma;
}

const opts = (over: any = {}) => ({ apply: true, limit: null, all: false, batchSize: 2, iUnderstandProduction: false, now: () => new Date('2026-12-18T10:00:00Z'), ...over });
const quiet = () => undefined;

describe('flip-punch-photos', () => {
  it('picks only older photos of a punch that have no copy yet', () => {
    expect(CANDIDATE_WHERE).toEqual({ capturedAsShown: false, displayObjectKey: null, punchEvidence: { isNot: null } });
  });

  it('the copy lives under the flipped folder with the same path', () => {
    expect(flippedPublicId('apex/attendance/punch/u1/abc')).toBe('apex/attendance/punch-flipped/u1/abc');
    expect(parseCloudinaryKey(key('abc')).publicId).toBe('apex/attendance/punch/u1/abc');
  });

  it('dry run: counts only, reads nothing from Cloudinary and writes nothing', async () => {
    const prisma = fakePrisma([{ id: 'a', objectKey: key('a') }, { id: 'l', objectKey: 'local-private:x.jpg:image%2Fjpeg' }]);
    const { copier, calls } = fakeCopier();
    const lines: string[] = [];
    expect(await run(prisma, copier, opts({ apply: false }), (l) => lines.push(l))).toEqual({ made: 0, reused: 0, remaining: 1 });
    expect(calls).toEqual([]);
    expect(prisma.attendancePunchPhoto.findMany).not.toHaveBeenCalled();
    expect(prisma.updates).toEqual([]);
    expect(lines[0]).toContain('Cloudinary 1, local (skipped, flipped on screen) 1');
    // Counts only: no ids, keys or URLs in the output.
    expect(lines.join(' ')).not.toMatch(/apex\/attendance|cloudinary:|https?:/);
  });

  it('apply with a limit: makes copies in batches and saves only the display columns', async () => {
    const prisma = fakePrisma(['a', 'b', 'c', 'd'].map((id) => ({ id, objectKey: key(id) })));
    const { copier } = fakeCopier();
    expect(await run(prisma, copier, opts({ limit: 3 }), quiet)).toEqual({ made: 3, reused: 0, remaining: 1 });
    expect(prisma.updates.map((u: any) => u.where.id)).toEqual(['a', 'b', 'c']);
    expect(prisma.updates[0].data).toEqual({
      displayObjectKey: `cloudinary:authenticated:image:${encodeURIComponent('apex/attendance/punch-flipped/u1/a')}:jpg`,
      displaySha256: sha(flippedBytes),
      displayFlippedAt: new Date('2026-12-18T10:00:00Z'),
    });
    // The evidence columns are never written.
    expect(Object.keys(prisma.updates[0].data)).not.toEqual(expect.arrayContaining(['objectKey', 'sha256', 'capturedAsShown']));
  });

  it('resumes: a second run picks up only photos still without a copy', async () => {
    const prisma = fakePrisma(['a', 'b', 'c'].map((id) => ({ id, objectKey: key(id) })));
    await run(prisma, fakeCopier().copier, opts({ limit: 2 }), quiet);
    expect(await run(prisma, fakeCopier().copier, opts({ all: true }), quiet)).toEqual({ made: 1, reused: 0, remaining: 0 });
    expect(prisma.updates.map((u: any) => u.where.id)).toEqual(['a', 'b', 'c']);
  });

  it('reuses a copy an interrupted run already uploaded, never uploading twice', async () => {
    const { copier, calls } = fakeCopier({ existing: flippedBytes });
    expect(await copyOne({ id: 'a', objectKey: key('a') }, copier)).toMatchObject({ reused: true, displaySha256: sha(flippedBytes) });
    expect(calls).toEqual(['check']);
  });

  it('stops when the uploaded copy does not match the flipped image', async () => {
    await expect(copyOne({ id: 'a', objectKey: key('a') }, fakeCopier({ badMd5: true }).copier)).rejects.toThrow('does not match');
  });

  it('refuses without a limit or --all, on production without the flag, and without Cloudinary keys', async () => {
    const prisma = fakePrisma([{ id: 'a', objectKey: key('a') }]);
    await expect(run(prisma, fakeCopier().copier, opts(), quiet)).rejects.toThrow('--limit');
    await expect(run(prisma, fakeCopier().copier, opts({ limit: 1, appEnv: 'production' }), quiet)).rejects.toThrow('--i-understand-production');
    await expect(run(prisma, null, opts({ limit: 1 }), quiet)).rejects.toThrow('Cloudinary keys');
    expect(prisma.updates).toEqual([]);
  });
});
