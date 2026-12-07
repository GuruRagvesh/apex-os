import { createHash } from 'crypto';
import type { JsonObject, JsonValue, DryRunDuplicate, DryRunException, DryRunReport, SnapshotManifest } from './contracts';
import { REPORT_FORMAT, REPORT_VERSION } from './contracts';
import { canonicalJson, hashOpaque } from './canonical';
import { ApprovedMapIndex } from './maps';
import { addDecimals } from './decimal';
import { loadManifest, readTableRows, sourceTable, verifyTableFile } from './snapshot-reader';
import { transformRow, type SourceReferenceIndex } from './transform';
import { normalizeCompanyName, normalizeEmail } from '../../src/modules/business/sales-crm/common/sales-crm-normalization';
import { normalizePhone } from '../../src/modules/business/sales-crm/leads/lead-identity';

interface DuplicateBucket { entityType: string; kind: DryRunDuplicate['matchKind']; ids: string[] }
const MAX_EXCEPTION_DETAILS = 10_000;
const MAX_DUPLICATE_DETAILS = 10_000;
const MAX_IDENTITY_KEYS = 500_000;
const MAX_SOURCE_IDENTITIES = 1_000_000;

function increment(record: Record<string, number>, key: string): void { record[key] = (record[key] ?? 0) + 1; }

function recordException(report: DryRunReport, value: DryRunException): void {
  increment(report.exceptionCounts, value.type);
  if (report.exceptions.length < MAX_EXCEPTION_DETAILS) report.exceptions.push(value);
  else report.exceptionsTruncated = true;
}
function addDuplicate(index: Map<string, DuplicateBucket>, entityType: string, kind: DryRunDuplicate['matchKind'], key: string, id: string): void {
  if (!key) return;
  const opaque = hashOpaque(`${entityType}:${kind}:${key}`);
  if (!index.has(opaque) && index.size >= MAX_IDENTITY_KEYS) throw new Error(`Identity index exceeds ${MAX_IDENTITY_KEYS} unique keys`);
  const bucket = index.get(opaque) ?? { entityType, kind, ids: [] };
  bucket.ids.push(id);
  index.set(opaque, bucket);
}

function sourceValue(row: JsonObject, ...keys: string[]): JsonValue | undefined {
  for (const key of keys) if (row[key] !== undefined) return row[key];
  return undefined;
}

function indexDuplicates(table: string, row: JsonObject, index: Map<string, DuplicateBucket>, report: DryRunReport): void {
  const id = String(row.id);
  const email = sourceValue(row, 'email');
  if (typeof email === 'string' && email.trim()) addDuplicate(index, table, 'EMAIL', normalizeEmail(email), id);
  for (const field of ['phone', 'alternatePhone', 'alternate_phone']) {
    const phone = sourceValue(row, field);
    if (typeof phone === 'string' && phone.trim()) {
      try { addDuplicate(index, table, 'PHONE', normalizePhone(phone), id); }
      catch { recordException(report, { type: 'CHECK_VIOLATION', sourceTable: table, legacyId: id, field, reason: 'Invalid phone format' }); }
    }
  }
  const company = sourceValue(row, 'companyName', 'company_name', 'company');
  if (typeof company === 'string' && company.trim()) addDuplicate(index, table, 'COMPANY', normalizeCompanyName(company), id);
  const gst = sourceValue(row, 'gst');
  if (typeof gst === 'string' && gst.trim()) addDuplicate(index, table, 'GST', gst.trim().toUpperCase(), id);
}

function aggregate(report: DryRunReport, table: string, row: JsonObject): void {
  const value = (key: string, fallback?: string) => String(row[key] ?? (fallback ? row[fallback] : '') ?? '');
  if (table === 'leads') increment(report.aggregates.leadStages, value('stage') || '<blank>');
  if (table === 'requirements') increment(report.aggregates.requirementStatuses, value('status') || '<blank>');
  if (table === 'deals') {
    increment(report.aggregates.dealStages, value('stage') || '<blank>');
    report.aggregates.dealValue = addDecimals(report.aggregates.dealValue, String(row.value));
  }
  if (table === 'followups') increment(report.aggregates.followupStatuses, value('status') || '<blank>');
}

export async function runDryRun(snapshotRoot: string, maps: ApprovedMapIndex, now = new Date()): Promise<DryRunReport> {
  const manifest: SnapshotManifest = loadManifest(snapshotRoot);
  if (maps.document.snapshotSha256 !== manifest.snapshotSha256) throw new Error('Approved maps do not match snapshot');
  const report: DryRunReport = {
    format: REPORT_FORMAT, version: REPORT_VERSION, mode: 'DRY_RUN', snapshotLabel: manifest.label,
    snapshotSha256: manifest.snapshotSha256, mapsSha256: maps.document.mapsSha256,
    targetCatalogueSha256: maps.document.targetCatalogueSha256, generatedAt: now.toISOString(),
    sourceCounts: {}, plannedCounts: {}, skippedCounts: {}, sourceChecksums: {}, targetChecksums: {},
    aggregates: { leadStages: {}, requirementStatuses: {}, dealStages: {}, followupStatuses: {}, dealValue: '0' },
    exceptions: [], exceptionCounts: {}, exceptionsTruncated: false, duplicateCandidates: [], duplicateCandidatesTruncated: false,
    guarantees: { databaseWrites: 0, outboundAttempts: 0, apexNotificationsCreated: 0, realtimeEventsEmitted: 0 },
  };
  const duplicates = new Map<string, DuplicateBucket>();
  const targetHashes = new Map<string, ReturnType<typeof createHash>>();
  const referenceIndex = new Map<string, Set<string>>();
  let indexedIdentities = 0;

  // Pass one verifies every input file and builds a bounded source-identity index. This lets the planning pass
  // distinguish a preserved legacy reference from an actual orphan without consulting either database.
  for (const tableManifest of manifest.tables) {
    await verifyTableFile(snapshotRoot, tableManifest);
    const table = sourceTable(tableManifest.name);
    report.sourceCounts[table] = 0;
    report.sourceChecksums[table] = tableManifest.sha256;
    for await (const row of readTableRows(snapshotRoot, tableManifest)) {
      report.sourceCounts[table] += 1;
      const id = typeof row.id === 'string' ? row.id : null;
      if (!id) throw new Error(`Snapshot row in ${table} has no string id`);
      indexedIdentities += 1;
      if (indexedIdentities > MAX_SOURCE_IDENTITIES) throw new Error(`Source identity index exceeds ${MAX_SOURCE_IDENTITIES} rows`);
      const ids = referenceIndex.get(table) ?? new Set<string>();
      ids.add(id);
      referenceIndex.set(table, ids);
    }
  }

  // Pass two performs deterministic transforms and calculations. It remains local-file-only and read-only.
  for (const tableManifest of manifest.tables) {
    const table = sourceTable(tableManifest.name);
    for await (const row of readTableRows(snapshotRoot, tableManifest)) {
      indexDuplicates(table, row, duplicates, report);
      aggregate(report, table, row);
      let result;
      try { result = transformRow(table, row, maps, referenceIndex as SourceReferenceIndex); }
      catch (error) {
        recordException(report, { type: 'CHECK_VIOLATION', sourceTable: table, legacyId: String(row.id), reason: error instanceof Error ? error.message.replace(/[\r\n]/g, ' ') : 'Invalid row' });
        increment(report.skippedCounts, table);
        continue;
      }
      result.exceptions.forEach((value) => recordException(report, value));
      if (!result.target && result.targetTable.startsWith('reference:')) {
        increment(report.plannedCounts, result.targetTable);
        continue;
      }
      if (!result.target) { increment(report.skippedCounts, table); continue; }
      increment(report.plannedCounts, result.targetTable);
      const hash = targetHashes.get(result.targetTable) ?? createHash('sha256');
      hash.update(canonicalJson(result.target as unknown as JsonValue));
      hash.update('\n');
      targetHashes.set(result.targetTable, hash);
    }
  }
  for (const [table, hash] of targetHashes) report.targetChecksums[table] = hash.digest('hex');
  const duplicateCandidates = [...duplicates.entries()]
    .filter(([, bucket]) => bucket.ids.length > 1)
    .map(([matchKeyHash, bucket]) => ({ entityType: bucket.entityType, matchKind: bucket.kind, matchKeyHash, recordIds: [...bucket.ids].sort() }))
    .sort((a, b) => a.matchKeyHash.localeCompare(b.matchKeyHash));
  report.duplicateCandidatesTruncated = duplicateCandidates.length > MAX_DUPLICATE_DETAILS;
  report.duplicateCandidates = duplicateCandidates.slice(0, MAX_DUPLICATE_DETAILS);
  report.exceptions.sort((a, b) => `${a.sourceTable}:${a.legacyId ?? ''}:${a.type}:${a.field ?? ''}`.localeCompare(`${b.sourceTable}:${b.legacyId ?? ''}:${b.type}:${b.field ?? ''}`));
  return report;
}
