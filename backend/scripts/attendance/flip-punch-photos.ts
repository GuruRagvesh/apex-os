/**
 * Makes a horizontally flipped COPY in Cloudinary of every punch photo saved before captures were stored as
 * their mirrored camera preview showed them (owner, 18 Dec 2026), so the photos in Cloudinary are the right
 * way round, not only on screen. Runbook: docs/operations/backup-recovery/punch-photo-flip-runbook.md.
 *
 * The original file is never changed: it stays the evidence record (objectKey, sha256), which the R2 archive
 * and photo reconciliation keep using. The copy goes to apex/attendance/punch-flipped/... as an authenticated
 * asset, and its reference is saved in displayObjectKey (with displaySha256, displayFlippedAt); the app shows
 * the copy when it is set. Undo: clear those three columns (optionally delete the punch-flipped folder).
 *
 * DRY RUN BY DEFAULT: without --apply nothing is read from Cloudinary and nothing is written.
 *
 *   npm run photos:flip-copies                          # dry run: counts only
 *   npm run photos:flip-copies -- --apply --limit=10    # 10 photos, check them by eye
 *   npm run photos:flip-copies -- --apply --all         # the rest, in batches (--batch-size=50)
 *
 * Picks photos of a punch with capturedAsShown false, no displayObjectKey yet and a Cloudinary reference.
 * Local development photos are counted and skipped (the screen flips them). Resumable: a photo that has its
 * copy is never picked again, and a copy left by an interrupted run is reused, not made twice. Stops at the
 * first error. Prints counts only: no names, emails, ids or URLs. Refuses APP_ENV=production unless
 * --i-understand-production is given.
 */
import { createHash } from 'crypto';

export const FLIPPED_FOLDER = 'apex/attendance/punch-flipped';
const ORIGINAL_FOLDER = 'apex/attendance/punch/';

const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex');

export interface CloudinaryRef { resourceType: string; publicId: string; format?: string }

export function parseCloudinaryKey(objectKey: string): CloudinaryRef {
  const [provider, type, resourceType, publicId, format] = objectKey.split(':');
  if (provider !== 'cloudinary' || type !== 'authenticated' || !publicId) throw new Error('Not an authenticated Cloudinary photo reference');
  return { resourceType: resourceType || 'image', publicId: decodeURIComponent(publicId), format: format ? decodeURIComponent(format) : undefined };
}

export function cloudinaryKey(ref: CloudinaryRef): string {
  return `cloudinary:authenticated:${ref.resourceType}:${encodeURIComponent(ref.publicId)}:${encodeURIComponent(ref.format ?? '')}`;
}

/** The copy's id mirrors the original's path under the flipped folder, so a re-run finds the same copy. */
export function flippedPublicId(originalPublicId: string): string {
  const rest = originalPublicId.startsWith(ORIGINAL_FOLDER) ? originalPublicId.slice(ORIGINAL_FOLDER.length) : originalPublicId.replace(/^\/+/, '');
  return `${FLIPPED_FOLDER}/${rest}`;
}

/** What the script needs from Cloudinary; the real one is cloudinaryCopier, tests fake it. */
export interface FlipCopier {
  /** The original, flipped by Cloudinary (a_hflip), as bytes. */
  flippedBytes(ref: CloudinaryRef): Promise<Buffer>;
  /** Bytes of an existing copy, or null when there is none. */
  existingCopy(ref: CloudinaryRef): Promise<Buffer | null>;
  /** Uploads the copy (never overwriting) and returns what Cloudinary stored. */
  uploadCopy(ref: CloudinaryRef, bytes: Buffer): Promise<{ publicId: string; format: string; md5: string }>;
}

export type Candidate = { id: string; objectKey: string };

export const CANDIDATE_WHERE = { capturedAsShown: false, displayObjectKey: null, punchEvidence: { isNot: null } } as const;

/** Makes (or reuses) the flipped copy of one photo and returns what to save on its row. */
export async function copyOne(photo: Candidate, copier: FlipCopier) {
  const original = parseCloudinaryKey(photo.objectKey);
  const target: CloudinaryRef = { resourceType: original.resourceType, publicId: flippedPublicId(original.publicId), format: original.format };
  const existing = await copier.existingCopy(target);
  if (existing) {
    // An interrupted run uploaded it but did not save the row: reuse it.
    return { reused: true, displayObjectKey: cloudinaryKey(target), displaySha256: sha256(existing) };
  }
  const bytes = await copier.flippedBytes(original);
  if (!bytes.length) throw new Error('Cloudinary returned an empty flipped image');
  const stored = await copier.uploadCopy(target, bytes);
  if (stored.md5 !== md5(bytes)) throw new Error('The uploaded copy does not match the flipped image');
  if (stored.publicId !== target.publicId) throw new Error('Cloudinary stored the copy under another id');
  return { reused: false, displayObjectKey: cloudinaryKey({ ...target, format: stored.format || target.format }), displaySha256: sha256(bytes) };
}

export interface RunOptions { apply: boolean; limit: number | null; all: boolean; batchSize: number; appEnv?: string; iUnderstandProduction: boolean; now?: () => Date }

/** The whole run. Returns counts only. */
export async function run(prisma: any, copier: FlipCopier | null, options: RunOptions, log: (line: string) => void) {
  const where = CANDIDATE_WHERE;
  const [cloudinaryCount, localCount, otherCount] = await Promise.all([
    prisma.attendancePunchPhoto.count({ where: { ...where, objectKey: { startsWith: 'cloudinary:' } } }),
    prisma.attendancePunchPhoto.count({ where: { ...where, objectKey: { startsWith: 'local-private:' } } }),
    prisma.attendancePunchPhoto.count({ where: { ...where, NOT: [{ objectKey: { startsWith: 'cloudinary:' } }, { objectKey: { startsWith: 'local-private:' } }] } }),
  ]);
  log(`Older punch photos without a flipped copy: Cloudinary ${cloudinaryCount}, local (skipped, flipped on screen) ${localCount}, other (skipped) ${otherCount}`);

  if (!options.apply) {
    log('DRY RUN: nothing was read from Cloudinary and nothing was written. Next: --apply --limit=10.');
    return { made: 0, reused: 0, remaining: cloudinaryCount };
  }
  if (options.limit === null && !options.all) throw new Error('With --apply, give --limit=N (start with 10) or --all.');
  if (options.appEnv === 'production' && !options.iUnderstandProduction) throw new Error('APP_ENV is production: add --i-understand-production to run here.');
  if (!copier) throw new Error('Cloudinary keys are missing here (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET).');

  const target = options.all ? cloudinaryCount : Math.min(options.limit ?? 0, cloudinaryCount);
  let made = 0;
  let reused = 0;
  while (made + reused < target) {
    const take = Math.min(options.batchSize, target - made - reused);
    // Rows that got their copy drop out of the filter, so each batch reads the next ones (resumable).
    const batch: Candidate[] = await prisma.attendancePunchPhoto.findMany({
      where: { ...where, objectKey: { startsWith: 'cloudinary:' } }, orderBy: { receivedAt: 'asc' }, take, select: { id: true, objectKey: true },
    });
    if (!batch.length) break;
    for (const photo of batch) {
      const result = await copyOne(photo, copier);
      await prisma.attendancePunchPhoto.update({
        where: { id: photo.id },
        data: { displayObjectKey: result.displayObjectKey, displaySha256: result.displaySha256, displayFlippedAt: (options.now ?? (() => new Date()))() },
      });
      if (result.reused) reused += 1; else made += 1;
    }
    log(`Progress: ${made + reused}/${target} (new copies ${made}, reused ${reused})`);
  }
  log(`Done: ${made} new flipped copies, ${reused} reused. Remaining without a copy: ${cloudinaryCount - made - reused}.`);
  return { made, reused, remaining: cloudinaryCount - made - reused };
}

/** The real Cloudinary side. */
export function cloudinaryCopier(cloudinary: any): FlipCopier {
  const signed = (ref: CloudinaryRef, transformation?: any[]) =>
    cloudinary.url(ref.publicId, { resource_type: ref.resourceType, type: 'authenticated', secure: true, sign_url: true, format: ref.format, transformation });
  const download = async (url: string) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Cloudinary download failed: HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  };
  return {
    flippedBytes: (ref) => download(signed(ref, [{ angle: 'hflip' }])),
    existingCopy: async (ref) => {
      try { await cloudinary.api.resource(ref.publicId, { type: 'authenticated', resource_type: ref.resourceType }); }
      catch (error: any) { if (error?.error?.http_code === 404 || error?.http_code === 404) return null; throw error; }
      return download(signed(ref));
    },
    uploadCopy: (ref, bytes) => new Promise((ok, fail) => {
      const stream = cloudinary.uploader.upload_stream(
        { public_id: ref.publicId, resource_type: ref.resourceType, type: 'authenticated', overwrite: false, image_metadata: false },
        (err: any, res: any) => (err ? fail(err) : res?.existing ? fail(new Error('A copy already exists under that id')) : ok({ publicId: res.public_id, format: res.format, md5: res.etag })),
      );
      stream.end(bytes);
    }),
  };
}

async function main() {
  try { require('dotenv').config(); } catch { /* the server's own environment */ }
  const { PrismaClient } = require('@prisma/client');
  const args = new Map(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.join('=') || 'true'] as const; }));
  const env = process.env;
  let copier: FlipCopier | null = null;
  if (env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET) {
    const { v2: cloudinary } = require('cloudinary');
    cloudinary.config({ cloud_name: env.CLOUDINARY_CLOUD_NAME, api_key: env.CLOUDINARY_API_KEY, api_secret: env.CLOUDINARY_API_SECRET });
    copier = cloudinaryCopier(cloudinary);
  }
  const prisma = new PrismaClient();
  try {
    await run(prisma, copier, {
      apply: args.get('apply') === 'true',
      limit: args.has('limit') ? Number(args.get('limit')) : null,
      all: args.get('all') === 'true',
      batchSize: Math.max(1, Number(args.get('batch-size') ?? 50)),
      appEnv: env.APP_ENV,
      iUnderstandProduction: args.get('i-understand-production') === 'true',
    }, (line) => console.log(line));
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => { console.error(`STOPPED: ${error?.message ?? error}`); process.exit(1); });
}
