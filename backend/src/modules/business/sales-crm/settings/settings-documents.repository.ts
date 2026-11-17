import { ConflictException, InternalServerErrorException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';

/**
 * Current settings documents and their immutable snapshots, all in `sales_crm_configurations` (WP-18 D1, no schema
 * change). A current document has a plain key (`default`, ...). A snapshot has the key `<document>@v<6 digits>`
 * (`default@v000001`) and its `version` column holds that number.
 *
 * Snapshots are insert-only: this module has no update or delete for them, and `assertCurrentKey` stops a current-
 * document write from ever touching a snapshot key. Snapshot `updatedById` is the author; Apex's permanent user deletion
 * reassigns it to the Deleted-account principal instead of deleting the row, so history survives (A39).
 */

export const SNAPSHOT_SEPARATOR = '@v';
export const SNAPSHOT_MAX_VERSION = 999_999;
export const COMPANY_PROFILE_DOCUMENT = 'company-profile';
export const TEMPLATES_DOCUMENT = 'communication-templates';

export type SnapshotChangeType = 'create' | 'update' | 'restore' | 'status';

/** The JSON stored in a snapshot row's `config`. */
export interface SnapshotPayload {
  kind: 'snapshot';
  documentKey: string;
  changeType: SnapshotChangeType;
  reason: string;
  restoredFromVersion?: number;
  /** Template snapshots: the template this revision belongs to (the snapshot holds that one template). */
  templateId?: string;
  snapshot: Record<string, unknown>;
}

export interface SnapshotRow {
  key: string;
  version: number;
  config: SnapshotPayload;
  createdAt: Date;
  updatedById: string | null;
  updatedBy: { id: string; name: string } | null;
}

type Db = Prisma.TransactionClient;

export function isSnapshotKey(key: string): boolean {
  return key.includes(SNAPSHOT_SEPARATOR);
}

export function snapshotKey(documentKey: string, version: number): string {
  assertCurrentKey(documentKey);
  if (!Number.isInteger(version) || version < 1 || version > SNAPSHOT_MAX_VERSION) {
    throw new InternalServerErrorException(`Settings snapshot version out of range: ${version}`);
  }
  return `${documentKey}${SNAPSHOT_SEPARATOR}${String(version).padStart(6, '0')}`;
}

export function assertCurrentKey(key: string) {
  if (!key || isSnapshotKey(key)) throw new InternalServerErrorException('A settings snapshot key cannot be used as a current document');
}

const UPDATED_BY = { select: { id: true, name: true } } as const;

export async function findCurrentDocument(db: Db, key: string) {
  assertCurrentKey(key);
  return db.salesCrmConfiguration.findUnique({ where: { key }, include: { updatedBy: UPDATED_BY } });
}

/**
 * Writes the current document with a compare-and-set on `version`. With no row, `expectedVersion` must be 0 and
 * version 1 is created; otherwise the row moves from `expectedVersion` to `expectedVersion + 1`. Returns the new version
 * or throws 409 SALES_CRM_SETTINGS_STALE.
 */
export async function writeCurrentDocument(db: Db, key: string, expectedVersion: number, config: Prisma.InputJsonValue, actorId: string, currentVersion: number | null): Promise<number> {
  assertCurrentKey(key);
  if (currentVersion === null) {
    if (expectedVersion !== 0) throw stale(0);
    await db.salesCrmConfiguration.create({ data: { key, config, version: 1, updatedById: actorId } });
    return 1;
  }
  if (currentVersion !== expectedVersion) throw stale(currentVersion);
  const result = await db.salesCrmConfiguration.updateMany({
    where: { key, version: expectedVersion },
    data: { config, version: expectedVersion + 1, updatedById: actorId },
  });
  if (result.count !== 1) throw stale(currentVersion);
  return expectedVersion + 1;
}

export function stale(currentVersion: number): ConflictException {
  return new ConflictException({ code: SALES_CRM_ERROR.SETTINGS_STALE, message: 'These settings were changed by someone else. Reload them and try again.', currentVersion });
}

/** Inserts an immutable snapshot. A duplicate key (unique violation) means two writers raced, which the locks prevent. */
export async function insertSnapshot(db: Db, input: { documentKey: string; version: number; actorId: string; changeType: SnapshotChangeType; reason: string; restoredFromVersion?: number; templateId?: string; snapshot: Record<string, unknown> }) {
  const payload: SnapshotPayload = {
    kind: 'snapshot',
    documentKey: input.documentKey,
    changeType: input.changeType,
    reason: input.reason,
    ...(input.restoredFromVersion !== undefined ? { restoredFromVersion: input.restoredFromVersion } : {}),
    ...(input.templateId !== undefined ? { templateId: input.templateId } : {}),
    snapshot: input.snapshot,
  };
  return db.salesCrmConfiguration.create({
    data: { key: snapshotKey(input.documentKey, input.version), version: input.version, config: payload as unknown as Prisma.InputJsonValue, updatedById: input.actorId },
  });
}

export async function findSnapshot(db: Db, documentKey: string, version: number): Promise<SnapshotRow | null> {
  if (!Number.isInteger(version) || version < 1 || version > SNAPSHOT_MAX_VERSION) return null;
  const row = await db.salesCrmConfiguration.findUnique({ where: { key: snapshotKey(documentKey, version) }, include: { updatedBy: UPDATED_BY } });
  return row ? toSnapshotRow(row) : null;
}

/** Newest first; `cursor` is the last version of the previous page (exclusive). */
export async function listSnapshots(db: Db, documentKey: string, options: { cursor?: number; limit: number; templateId?: string }): Promise<{ items: SnapshotRow[]; nextCursor: number | null }> {
  assertCurrentKey(documentKey);
  const rows = await db.salesCrmConfiguration.findMany({
    where: {
      key: { startsWith: `${documentKey}${SNAPSHOT_SEPARATOR}` },
      ...(options.cursor ? { version: { lt: options.cursor } } : {}),
      ...(options.templateId ? { config: { path: ['templateId'], equals: options.templateId } } : {}),
    },
    include: { updatedBy: UPDATED_BY },
    orderBy: { version: 'desc' },
    take: options.limit + 1,
  });
  const page = rows.slice(0, options.limit).map(toSnapshotRow);
  return { items: page, nextCursor: rows.length > options.limit ? page[page.length - 1].version : null };
}

/** The highest snapshot number of a document, or 0. Call under that document's settings lock. */
export async function latestSnapshotVersion(db: Db, documentKey: string): Promise<number> {
  assertCurrentKey(documentKey);
  const row = await db.salesCrmConfiguration.findFirst({ where: { key: { startsWith: `${documentKey}${SNAPSHOT_SEPARATOR}` } }, orderBy: { version: 'desc' }, select: { version: true } });
  return row?.version ?? 0;
}

function toSnapshotRow(row: any): SnapshotRow {
  return { key: row.key, version: row.version, config: row.config as SnapshotPayload, createdAt: row.createdAt, updatedById: row.updatedById ?? null, updatedBy: row.updatedBy ? { id: row.updatedBy.id, name: row.updatedBy.name } : null };
}

/** The history entry the versions routes return. */
export function historyEntry(row: SnapshotRow, includeSnapshot = false) {
  return {
    version: row.version,
    changedAt: row.createdAt.toISOString(),
    changedBy: row.updatedBy,
    reason: row.config?.reason ?? null,
    changeType: row.config?.changeType ?? null,
    restoredFromVersion: row.config?.restoredFromVersion ?? null,
    ...(includeSnapshot ? { snapshot: row.config?.snapshot ?? {} } : {}),
  };
}
