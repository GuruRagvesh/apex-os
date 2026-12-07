import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesCrmAuditService } from '../common/sales-crm-audit.service';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { SalesCrmIdempotencyService } from '../common/sales-crm-idempotency.service';
import { runIdempotently } from '../common/sales-crm-idempotent-run';
import { lockSettingsDocument, lockSettingsName } from '../common/sales-crm-row-locks';
import { CONFIGURATION_DOCUMENT_KEY, EditableConfig, readOnlyVocabularies } from './crm-configuration.defaults';
import { assertConfigurationSize, changedConfigurationKeys, configurationFromSnapshot, readStoredConfiguration, validateConfigurationPatch } from './crm-configuration.schema';
import { RestoreConfigurationDto, SettingsVersionsQueryDto, UpdateConfigurationDto } from './dto/settings.dto';
import { findCurrentDocument, findSnapshot, historyEntry, insertSnapshot, listSnapshots, SnapshotChangeType, stale, writeCurrentDocument } from './settings-documents.repository';
import { CRM_PERSON } from '../common/sales-crm-person';
import { crmDisplayName } from '../common/sales-crm-person';

export const SETTINGS_AUDIT_ENTITY = 'sales_crm.settings';
export const CONFIGURATION_UPDATED_ACTION = 'crm.settings.configuration_updated';
export const CONFIGURATION_RESTORED_ACTION = 'crm.settings.configuration_restored';
const RESTORE_SCOPE = 'sales-crm.settings.configuration.restore';
const SERVICE_LINE_LIMIT = 500;

type Db = Prisma.TransactionClient | PrismaService;

export interface ConfigurationResponse {
  key: string;
  version: number;
  updatedAt: string | null;
  updatedBy: { id: string; name: string } | null;
  editable: EditableConfig;
  readOnly: ReturnType<typeof readOnlyVocabularies>;
  /** Stored keys that failed validation (for example from a migrated source row) and are shown with their default. */
  defaultedKeys: string[];
  /** Restore only: snapshot keys that are now read-only or retired and were not restored. */
  droppedKeys?: string[];
}

/** Checks the reason the DTO left optional, so a missing reason has its own error code. */
export function requireReason(reason: string | undefined): string {
  const value = (reason ?? '').trim();
  if (value.length < 3) throw new BadRequestException({ code: SALES_CRM_ERROR.REASON_REQUIRED, message: 'Give a reason of at least 3 characters for this change.' });
  return value;
}

/**
 * CRM configuration (WP-18 routes 1-5, R02). Every change is one transaction: settings lock, row lock, compare-and-set on
 * `version`, the new immutable snapshot and the audit row. Nothing is emitted or sent (WP-20 owns real-time sync).
 */
@Injectable()
export class CrmConfigurationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: SalesCrmAuditService,
    private readonly idempotency: SalesCrmIdempotencyService,
    private readonly events: SalesCrmEventsService,
  ) {}

  async get(): Promise<ConfigurationResponse> {
    return this.read(this.prisma);
  }

  async update(dto: UpdateConfigurationDto, actorId: string): Promise<ConfigurationResponse> {
    const reason = requireReason(dto.reason);
    const patch = validateConfigurationPatch(dto.config);
    return this.prisma.$transaction(async (tx) => {
      const locked = await this.lock(tx);
      const current = await findCurrentDocument(tx, CONFIGURATION_DOCUMENT_KEY);
      const before = readStoredConfiguration(current?.config).config;
      const after = { ...before, ...patch } as EditableConfig;
      assertConfigurationSize(after);
      const changed = changedConfigurationKeys(before, after);
      // The version check comes first, so a stale client is told so even when its edit happens to change nothing.
      if ((locked?.version ?? 0) !== dto.expectedVersion) throw stale(locked?.version ?? 0);
      // No-op: nothing changed, so nothing is written and the current version is returned.
      if (changed.length === 0) return this.read(tx);
      await this.commitChange(tx, { actorId, reason, before, after, changed, expectedVersion: dto.expectedVersion, currentVersion: locked?.version ?? null, changeType: locked ? 'update' : 'create' });
      return this.read(tx);
    });
  }

  async versions(query: SettingsVersionsQueryDto) {
    const page = await listSnapshots(this.prisma, CONFIGURATION_DOCUMENT_KEY, { cursor: query.cursor, limit: query.limit ?? 20 });
    return { items: page.items.map((row) => historyEntry(row)), nextCursor: page.nextCursor };
  }

  async version(version: number) {
    const row = await findSnapshot(this.prisma, CONFIGURATION_DOCUMENT_KEY, version);
    if (!row) throw versionNotFound();
    const { snapshot, ...entry } = historyEntry(row, true) as ReturnType<typeof historyEntry> & { snapshot: Record<string, unknown> };
    return { ...entry, snapshot: configurationFromSnapshot(snapshot).config };
  }

  /**
   * Restores snapshot K as a new version N+1 (history is never rewritten). An optional X-Idempotency-Key makes a retried
   * request return the first result instead of a 409.
   */
  async restore(version: number, dto: RestoreConfigurationDto, actorId: string, idempotencyKey?: string): Promise<ConfigurationResponse> {
    const reason = requireReason(dto.reason);
    return runIdempotently<ConfigurationResponse>(
      { prisma: this.prisma, idempotency: this.idempotency, events: this.events },
      {
        scope: RESTORE_SCOPE,
        actorId,
        rawKey: idempotencyKey,
        payload: { version, expectedVersion: dto.expectedVersion, reason },
        replay: (claimedAt) => this.replayRestore(version, actorId, claimedAt),
        run: async (tx) => {
          const snapshotRow = await findSnapshot(tx, CONFIGURATION_DOCUMENT_KEY, version);
          if (!snapshotRow) throw versionNotFound();
          const { config: after, droppedKeys } = configurationFromSnapshot(snapshotRow.config?.snapshot);
          const locked = await this.lock(tx);
          const current = await findCurrentDocument(tx, CONFIGURATION_DOCUMENT_KEY);
          const before = readStoredConfiguration(current?.config).config;
          await this.commitChange(tx, {
            actorId,
            reason,
            before,
            after,
            changed: changedConfigurationKeys(before, after),
            expectedVersion: dto.expectedVersion,
            currentVersion: locked?.version ?? null,
            changeType: 'restore',
            restoredFromVersion: version,
          });
          return { result: { ...(await this.read(tx)), droppedKeys }, envelopes: [] };
        },
      },
    );
  }

  private async lock(tx: Prisma.TransactionClient) {
    await lockSettingsName(tx, CONFIGURATION_DOCUMENT_KEY);
    return lockSettingsDocument(tx, CONFIGURATION_DOCUMENT_KEY);
  }

  private async commitChange(
    tx: Prisma.TransactionClient,
    input: { actorId: string; reason: string; before: EditableConfig; after: EditableConfig; changed: string[]; expectedVersion: number; currentVersion: number | null; changeType: SnapshotChangeType; restoredFromVersion?: number },
  ) {
    const newVersion = await writeCurrentDocument(tx, CONFIGURATION_DOCUMENT_KEY, input.expectedVersion, input.after as unknown as Prisma.InputJsonValue, input.actorId, input.currentVersion);
    await insertSnapshot(tx, {
      documentKey: CONFIGURATION_DOCUMENT_KEY,
      version: newVersion,
      actorId: input.actorId,
      changeType: input.changeType,
      reason: input.reason,
      restoredFromVersion: input.restoredFromVersion,
      snapshot: input.after as unknown as Record<string, unknown>,
    });
    const pick = (config: EditableConfig) => Object.fromEntries(input.changed.map((key) => [key, (config as any)[key]]));
    await this.audit.record(
      {
        actorId: input.actorId,
        action: input.changeType === 'restore' ? CONFIGURATION_RESTORED_ACTION : CONFIGURATION_UPDATED_ACTION,
        entityType: SETTINGS_AUDIT_ENTITY,
        entityId: CONFIGURATION_DOCUMENT_KEY,
        before: pick(input.before),
        after: pick(input.after),
        metadata: {
          reason: input.reason,
          changedKeys: input.changed,
          version: newVersion,
          ...(input.changeType === 'restore' ? { fromVersion: input.restoredFromVersion, newVersion } : {}),
        },
      },
      tx,
    );
    return newVersion;
  }

  private async replayRestore(version: number, actorId: string, claimedAt: Date): Promise<ConfigurationResponse | null> {
    const rows = await this.prisma.salesCrmConfiguration.findMany({
      where: { key: { startsWith: `${CONFIGURATION_DOCUMENT_KEY}@v` }, updatedById: actorId, createdAt: { gte: new Date(claimedAt.getTime() - 1000) } },
      orderBy: { version: 'asc' },
      include: { updatedBy: CRM_PERSON },
    });
    const row = rows.find((candidate) => (candidate.config as any)?.changeType === 'restore' && (candidate.config as any)?.restoredFromVersion === version);
    if (!row) return null;
    const restored = configurationFromSnapshot((row.config as any)?.snapshot);
    return {
      key: CONFIGURATION_DOCUMENT_KEY,
      version: row.version,
      updatedAt: row.createdAt.toISOString(),
      updatedBy: row.updatedBy ? { id: row.updatedBy.id, name: crmDisplayName(row.updatedBy) ?? row.updatedBy.name } : null,
      editable: restored.config,
      readOnly: readOnlyVocabularies(await this.serviceLines(this.prisma)),
      defaultedKeys: [],
      droppedKeys: configurationFromSnapshot((await findSnapshot(this.prisma, CONFIGURATION_DOCUMENT_KEY, version))?.config?.snapshot).droppedKeys,
    };
  }

  private async read(db: Db): Promise<ConfigurationResponse> {
    const [current, serviceLines] = await Promise.all([findCurrentDocument(db as Prisma.TransactionClient, CONFIGURATION_DOCUMENT_KEY), this.serviceLines(db)]);
    const { config, defaultedKeys } = readStoredConfiguration(current?.config);
    return {
      key: CONFIGURATION_DOCUMENT_KEY,
      version: current?.version ?? 0,
      updatedAt: current?.updatedAt ? current.updatedAt.toISOString() : null,
      updatedBy: current?.updatedBy ? { id: current.updatedBy.id, name: crmDisplayName(current.updatedBy) ?? current.updatedBy.name } : null,
      editable: config,
      readOnly: readOnlyVocabularies(serviceLines),
      defaultedKeys,
    };
  }

  private async serviceLines(db: Db): Promise<string[]> {
    const rows = await (db as any).salesCrmServiceLine.findMany({ where: { archivedAt: null }, select: { name: true }, orderBy: { name: 'asc' }, take: SERVICE_LINE_LIMIT });
    return [...new Set<string>(rows.map((row: { name: string }) => row.name))];
  }
}

export function versionNotFound(): NotFoundException {
  return new NotFoundException({ code: SALES_CRM_ERROR.VERSION_NOT_FOUND, message: 'That settings version does not exist.' });
}
