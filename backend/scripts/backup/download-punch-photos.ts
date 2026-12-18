/**
 * Downloads a full copy of every attendance punch photo to a folder on this computer (owner, 18 Dec 2026),
 * e.g. before the flipped-copy job (scripts/attendance/flip-punch-photos.ts).
 *
 *   npm run backup:download-photos -- --out="D:\apex-photo-backup"
 *   npm run backup:download-photos -- --out="D:\apex-photo-backup" --limit=50
 *
 * Reads the environment's database (DATABASE_URL) and Cloudinary (CLOUDINARY_*), from the shell or from
 * backend/.env; never commit them. Only reads: nothing in the database or Cloudinary is changed.
 *
 * Each original goes to <out>/<yyyy>/<mm>/<photoId>.<format> (the same id/date layout as the R2 archive),
 * through a short-lived signed URL minted here and never printed. Each file is checked against the row's
 * size and sha256. A file already present with the right hash is skipped, so a re-run continues where it
 * stopped. Local development photos are copied from the local photo folder when present. <out>/manifest.csv
 * lists photoId, receivedAt, byteSize, sha256, file and status: no names, emails or URLs. Prints counts only.
 * Refuses a folder inside the repository, so photos can never be committed by accident.
 */
import { copyFile, mkdir, rename, rm, stat, writeFile } from 'fs/promises';
import { existsSync } from 'fs';
import { dirname, isAbsolute, join, relative, resolve } from 'path';
import { archiveObjectKey } from './photo-archive';
import { sha256File } from '../../src/modules/platform/backup-vault/r2-vault';

export const REPO_ROOT = resolve(__dirname, '..', '..', '..');

export type DownloadStatus = 'DOWNLOADED' | 'ALREADY_PRESENT' | 'HASH_MISMATCH' | 'LOCAL_COPIED' | 'LOCAL_NOT_FOUND' | 'SOURCE_NOT_FOUND' | 'FAILED';
export interface PhotoRow { id: string; objectKey: string; sha256: string; byteSize: number; receivedAt: Date }
export interface DownloadDeps {
  signedUrlFor: (objectKey: string) => string;
  download: (url: string, destination: string) => Promise<void>;
  localDirectory: string;
}
export interface ManifestRow { photoId: string; receivedAt: string; byteSize: number; sha256: string; file: string; status: DownloadStatus }

/** True when `out` is the repository or inside it. */
export function isInsideRepo(out: string, repoRoot = REPO_ROOT): boolean {
  const rel = relative(resolve(repoRoot), resolve(out));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function formatOf(objectKey: string): string {
  if (objectKey.startsWith('cloudinary:')) return decodeURIComponent(objectKey.split(':')[4] || '') || 'jpg';
  const local = /^local-private:[^:]+\.(jpg|png|webp):/.exec(objectKey);
  return local?.[1] ?? 'jpg';
}

/** <yyyy>/<mm>/<photoId>.<format>, relative to the output folder. */
export function relativePathFor(photo: Pick<PhotoRow, 'id' | 'receivedAt' | 'objectKey'>): string {
  return `${archiveObjectKey(photo).replace(/^attendance-photos\//, '')}.${formatOf(photo.objectKey)}`;
}

async function matches(path: string, photo: PhotoRow): Promise<boolean> {
  if (!existsSync(path)) return false;
  return (await stat(path)).size === photo.byteSize && (await sha256File(path)) === photo.sha256;
}

/** Saves one photo under `out`. Never throws for one photo: the status says what happened. */
export async function downloadOne(photo: PhotoRow, out: string, deps: DownloadDeps): Promise<ManifestRow> {
  const file = relativePathFor(photo);
  const target = join(out, file);
  const row = (status: DownloadStatus): ManifestRow => ({ photoId: photo.id, receivedAt: photo.receivedAt.toISOString(), byteSize: photo.byteSize, sha256: photo.sha256, file: file.replace(/\\/g, '/'), status });
  try {
    if (await matches(target, photo)) return row('ALREADY_PRESENT');
    await mkdir(dirname(target), { recursive: true });
    const part = `${target}.part`;
    if (photo.objectKey.startsWith('local-private:')) {
      const name = /^local-private:([^:]+):/.exec(photo.objectKey)?.[1];
      const source = name ? join(deps.localDirectory, name) : '';
      if (!name || !existsSync(source)) return row('LOCAL_NOT_FOUND');
      await copyFile(source, part);
    } else {
      try { await deps.download(deps.signedUrlFor(photo.objectKey), part); }
      catch (error: any) {
        await rm(part, { force: true });
        return row(/\b404\b|not found/i.test(String(error?.message ?? error)) ? 'SOURCE_NOT_FOUND' : 'FAILED');
      }
    }
    // Kept even when it differs from the row (what the store holds is still worth having), but marked.
    const ok = (await stat(part)).size === photo.byteSize && (await sha256File(part)) === photo.sha256;
    await rename(part, target);
    if (!ok) return row('HASH_MISMATCH');
    return row(photo.objectKey.startsWith('local-private:') ? 'LOCAL_COPIED' : 'DOWNLOADED');
  } catch {
    return row('FAILED');
  }
}

export function manifestCsv(rows: ManifestRow[]): string {
  const header = 'photoId,receivedAt,byteSize,sha256,file,status';
  const cell = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [header, ...rows.map((r) => [r.photoId, r.receivedAt, r.byteSize, r.sha256, r.file, r.status].map(cell).join(','))].join('\n') + '\n';
}

export async function runDownload(listPage: (after: { receivedAt: Date; id: string } | null, take: number) => Promise<PhotoRow[]>, out: string, deps: DownloadDeps, limit: number | null, log: (line: string) => void) {
  if (isInsideRepo(out)) throw new Error('Choose a folder outside the repository, so photos can never be committed.');
  await mkdir(out, { recursive: true });
  const rows: ManifestRow[] = [];
  let after: { receivedAt: Date; id: string } | null = null;
  while (limit === null || rows.length < limit) {
    const page = await listPage(after, Math.min(200, limit === null ? 200 : limit - rows.length));
    if (!page.length) break;
    for (const photo of page) rows.push(await downloadOne(photo, out, deps));
    after = { receivedAt: page[page.length - 1].receivedAt, id: page[page.length - 1].id };
    log(`Progress: ${rows.length}`);
  }
  await writeFile(join(out, 'manifest.csv'), manifestCsv(rows));
  const counts = rows.reduce((acc: Record<string, number>, r) => { acc[r.status] = (acc[r.status] ?? 0) + 1; return acc; }, {});
  log(`Done: ${rows.length} photos. ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')}. Manifest: manifest.csv in the output folder.`);
  return counts;
}

async function main() {
  try { require('dotenv').config(); } catch { /* the shell's own environment */ }
  const args = new Map(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.join('=') || 'true'] as const; }));
  const out = args.get('out');
  if (!out || out === 'true') throw new Error('Give --out=<folder on this computer, outside the repository>.');
  const limit = args.has('limit') ? Math.max(1, Number(args.get('limit'))) : null;
  const env = process.env;
  const hasCloudinary = Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET);
  const { v2: cloudinary } = require('cloudinary');
  if (hasCloudinary) cloudinary.config({ cloud_name: env.CLOUDINARY_CLOUD_NAME, api_key: env.CLOUDINARY_API_KEY, api_secret: env.CLOUDINARY_API_SECRET });
  const { makeSignedUrlFactory, streamDownload } = require('./run-photo-archive');
  const { PrismaClient } = require('@prisma/client');
  const prisma = new PrismaClient();
  try {
    const [database] = await prisma.$queryRawUnsafe('select current_database() as name') as Array<{ name: string }>;
    console.log(`Database: ${database?.name}. Cloudinary keys present: ${hasCloudinary ? 'yes' : 'no (Cloudinary photos will be FAILED)'}`);
    await runDownload(
      (after, take) => prisma.attendancePunchPhoto.findMany({
        where: after ? { OR: [{ receivedAt: { gt: after.receivedAt } }, { receivedAt: after.receivedAt, id: { gt: after.id } }] } : {},
        orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
        take,
        select: { id: true, objectKey: true, sha256: true, byteSize: true, receivedAt: true },
      }),
      resolve(out),
      {
        signedUrlFor: hasCloudinary ? makeSignedUrlFactory() : () => { throw new Error('Cloudinary keys are missing'); },
        download: streamDownload,
        localDirectory: resolve(env.ATTENDANCE_PHOTO_LOCAL_DIR || resolve(process.cwd(), 'private', 'attendance-punch-photos')),
      },
      limit,
      (line) => console.log(line),
    );
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => { console.error(`STOPPED: ${error?.message ?? error}`); process.exit(1); });
}
