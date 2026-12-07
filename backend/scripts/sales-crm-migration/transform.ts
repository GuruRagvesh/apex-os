import type { JsonObject, JsonValue, SourceTable, DryRunException } from './contracts';
import { ApprovedMapIndex } from './maps';
import { hashOpaque } from './canonical';
import { assertDecimal } from './decimal';

export interface TransformResult {
  targetTable: string;
  target: JsonObject | null;
  exceptions: DryRunException[];
}
export type SourceReferenceIndex = ReadonlyMap<string, ReadonlySet<string>>;

const ARCHIVE_TABLES = new Set(['domain_events', 'trainer_invitations', 'backup_history']);
const REFERENCE_ONLY = new Set(['roles', 'permissions', 'role_permissions', 'functions', 'users']);
const TARGET_TABLES: Record<string, string> = {
  audit_logs: 'sales_crm_legacy_audit_logs', notifications: 'sales_crm_notifications', file_metadata: 'sales_crm_files',
  crm_configurations: 'sales_crm_configurations', company_profiles: 'sales_crm_company_profiles',
  client_master: 'sales_crm_clients', contact_master: 'sales_crm_contacts', trainer_master: 'sales_crm_trainers',
  lead_phones: 'sales_crm_lead_phones', lead_activities: 'sales_lead_activities', lead_notes: 'sales_crm_lead_notes',
  lead_access_grants: 'sales_crm_lead_access_grants', ownership_transfer_requests: 'sales_crm_ownership_transfer_requests',
  ownership_transfer_approvals: 'sales_crm_ownership_transfer_approvals', lead_ownership_history: 'sales_crm_lead_ownership_histories',
  lead_column_preferences: 'sales_crm_lead_column_preferences', requirements: 'sales_requirements',
  requirement_trainers: 'sales_crm_requirement_trainers', requirement_activities: 'sales_crm_requirement_activities',
  requirement_notes: 'sales_crm_requirement_notes', requirement_trainer_matches: 'sales_crm_requirement_trainer_matches',
  requirement_ownership_history: 'sales_crm_requirement_ownership_histories', requirement_documents: 'sales_crm_requirement_documents',
  trainer_documents: 'sales_crm_trainer_documents', import_batches: 'sales_crm_import_batches', data_export_logs: 'sales_crm_export_logs',
  client_trainers: 'sales_crm_client_trainers', client_activities: 'sales_crm_client_activities', client_followups: 'sales_crm_client_followups',
  client_notes: 'sales_crm_client_notes', trainer_activities: 'sales_crm_trainer_activities', trainer_feedback: 'sales_crm_trainer_feedbacks',
  vendor_master: 'sales_crm_vendors', service_line_master: 'sales_crm_service_lines', lead_master_records: 'sales_crm_lead_master_records',
  user_functions: 'sales_crm_access_functions', user_permission_overrides: 'sales_crm_action_overrides',
};

const USER_REFERENCE_FIELDS = new Set([
  'userId', 'ownerId', 'createdById', 'actorId', 'uploadedById', 'updatedById', 'wonById', 'targetUserId',
  'requesterId', 'fromOwnerId', 'toOwnerId', 'approverId', 'reviewedById', 'changedById', 'sourcingLeadId',
  'confirmedById', 'transferredById', 'grantedById', 'previousOwnerId', 'newOwnerId', 'managerId', 'teamLeadId',
]);
const ENTITY_REFERENCE_FIELDS = new Set(['leadId', 'requirementId', 'clientId', 'contactId', 'trainerId', 'fileId', 'mappingId']);
const ENTITY_REFERENCE_TABLES: Record<string, SourceTable> = {
  leadId: 'leads', requirementId: 'requirements', clientId: 'client_master', contactId: 'contact_master',
  trainerId: 'trainer_master', fileId: 'file_metadata', mappingId: 'requirement_trainers',
};

function string(row: JsonObject, ...keys: string[]): string | null {
  for (const key of keys) if (typeof row[key] === 'string' && row[key]) return row[key] as string;
  return null;
}

function camelKey(value: string): string {
  return value.replace(/_([a-z])/g, (_match, letter: string) => letter.toUpperCase());
}

function mapReference(
  maps: Map<string, string | null>, sourceId: string | null, type: DryRunException['type'], table: string,
  legacyId: string, field: string, exceptions: DryRunException[],
): string | null {
  if (!sourceId) return null;
  const mapped = maps.get(sourceId);
  if (mapped) return mapped;
  exceptions.push({ type, sourceTable: table, legacyId, field, referenceHash: hashOpaque(sourceId), reason: 'No approved target mapping' });
  return null;
}

function checkSourceReference(
  referenceIndex: SourceReferenceIndex | undefined, sourceId: string | null, table: string, legacyId: string,
  field: string, referencedTable: SourceTable, exceptions: DryRunException[],
): void {
  if (!referenceIndex || !sourceId) return;
  if (referenceIndex.get(referencedTable)?.has(sourceId)) return;
  exceptions.push({
    type: 'ORPHAN_REFERENCE', sourceTable: table, legacyId, field, referenceHash: hashOpaque(sourceId),
    reason: `Referenced ${referencedTable} row is absent from the verified snapshot`,
  });
}

function scrubArchive(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(scrubArchive);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([key]) => !/(password|token|secret|credential|authorization)/i.test(key)).map(([key, child]) => [key, scrubArchive(child)])) as JsonValue;
  }
  return value;
}

function indiaParts(timestamp: string): { followupDate: string; followupTime: string } {
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.valueOf())) throw new Error('Invalid dueAt timestamp');
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(parsed);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '';
  return { followupDate: `${get('year')}-${get('month')}-${get('day')}`, followupTime: `${get('hour')}:${get('minute')}` };
}

export function transformRow(
  table: SourceTable, row: JsonObject, maps: ApprovedMapIndex, referenceIndex?: SourceReferenceIndex,
): TransformResult {
  const legacyId = string(row, 'id')!;
  const exceptions: DryRunException[] = [];
  if (REFERENCE_ONLY.has(table)) return { targetTable: `reference:${table}`, target: null, exceptions };
  if (ARCHIVE_TABLES.has(table)) {
    return {
      targetTable: 'sales_crm_legacy_archives',
      target: { sourceTable: table, legacyId, payload: scrubArchive(row), occurredAt: row.createdAt ?? null },
      exceptions,
    };
  }
  if (table === 'leads') {
    const ownerId = mapReference(maps.users, string(row, 'ownerId', 'owner_id'), 'UNMATCHED_USER', table, legacyId, 'ownerId', exceptions);
    const createdById = mapReference(maps.users, string(row, 'createdById', 'created_by_id'), 'UNMATCHED_USER', table, legacyId, 'createdById', exceptions);
    return {
      targetTable: 'sales_leads',
      target: {
        legacyId, ownerId, legacyOwnerId: ownerId ? null : string(row, 'ownerId', 'owner_id'), createdById,
        legacyCreatedById: createdById ? null : string(row, 'createdById', 'created_by_id'), company: row.company ?? '',
        poc: row.poc ?? '', email: row.email ?? '', phone: row.phone ?? null, alternatePhone: row.alternatePhone ?? row.alternate_phone ?? null,
        leadStage: row.stage ?? 'Created', leadSource: row.source ?? '', score: row.leadScore ?? row.lead_score ?? null,
        tagsNext: row.tags ?? [], lastActivityDate: row.lastActivityAt ?? row.last_activity_at ?? null,
        createdAt: row.createdAt ?? row.created_at, updatedAt: row.updatedAt ?? row.updated_at,
      },
      exceptions,
    };
  }
  if (table === 'followups') {
    const dueAt = string(row, 'dueAt', 'due_at');
    if (!dueAt) return { targetTable: 'sales_crm_followups', target: null, exceptions: [{ type: 'CHECK_VIOLATION', sourceTable: table, legacyId, field: 'dueAt', reason: 'Missing due timestamp' }] };
    const createdById = mapReference(maps.users, string(row, 'createdById', 'created_by_id'), 'UNMATCHED_USER', table, legacyId, 'createdById', exceptions);
    checkSourceReference(referenceIndex, string(row, 'leadId', 'lead_id'), table, legacyId, 'leadId', 'leads', exceptions);
    const derived = indiaParts(dueAt);
    return { targetTable: 'sales_crm_followups', target: { legacyId, leadLegacyId: string(row, 'leadId', 'lead_id'), dueAt, ...derived, status: row.status ?? 'Pending', createdById, legacyCreatedById: createdById ? null : string(row, 'createdById', 'created_by_id') }, exceptions };
  }
  if (table === 'deals') {
    const value = assertDecimal(row.value, 'deal value');
    const wonById = mapReference(maps.users, string(row, 'wonById', 'won_by_id'), 'UNMATCHED_USER', table, legacyId, 'wonById', exceptions);
    checkSourceReference(referenceIndex, string(row, 'leadId', 'lead_id'), table, legacyId, 'leadId', 'leads', exceptions);
    checkSourceReference(referenceIndex, string(row, 'requirementId', 'requirement_id'), table, legacyId, 'requirementId', 'requirements', exceptions);
    return { targetTable: 'sales_deals', target: { legacyId, leadLegacyId: string(row, 'leadId', 'lead_id'), requirementLegacyId: string(row, 'requirementId', 'requirement_id'), stage: row.stage, value, valueNext: value, paymentStatus: row.paymentStatus ?? row.payment_status, status: row.status ?? 'Active', wonById, legacyWonById: wonById ? null : string(row, 'wonById', 'won_by_id') }, exceptions };
  }
  if (table === 'audit_logs') {
    const userId = mapReference(maps.users, string(row, 'userId', 'user_id'), 'UNMATCHED_USER', table, legacyId, 'userId', exceptions);
    return { targetTable: 'sales_crm_legacy_audit_logs', target: { legacyId, userId, legacyUserId: userId ? null : string(row, 'userId', 'user_id'), action: row.action, collection: row.collection, entityId: row.entityId ?? row.entity_id ?? null, status: row.status ?? 'SUCCESS', beforeJson: row.beforeJson ?? row.before_json ?? null, afterJson: row.afterJson ?? row.after_json ?? null, metadata: row.metadata ?? null, deduplicationKey: row.deduplicationKey ?? row.deduplication_key ?? null, createdAt: row.createdAt ?? row.created_at }, exceptions };
  }
  if (table === 'notifications') {
    const targetUserId = mapReference(maps.users, string(row, 'targetUserId', 'target_user_id'), 'UNMATCHED_USER', table, legacyId, 'targetUserId', exceptions);
    if (!targetUserId) return { targetTable: 'sales_crm_notifications', target: null, exceptions };
    const actorId = mapReference(maps.users, string(row, 'actorId', 'actor_id'), 'UNMATCHED_USER', table, legacyId, 'actorId', exceptions);
    checkSourceReference(referenceIndex, string(row, 'leadId', 'lead_id'), table, legacyId, 'leadId', 'leads', exceptions);
    checkSourceReference(referenceIndex, string(row, 'requirementId', 'requirement_id'), table, legacyId, 'requirementId', 'requirements', exceptions);
    checkSourceReference(referenceIndex, string(row, 'followupId', 'followup_id'), table, legacyId, 'followupId', 'followups', exceptions);
    return { targetTable: 'sales_crm_notifications', target: { legacyId, sourceEventId: row.sourceEventId ?? row.source_event_id ?? null, actorId, legacyActorId: actorId ? null : string(row, 'actorId', 'actor_id'), targetUserId, eventType: row.eventType ?? row.event_type, entityType: row.entityType ?? row.entity_type, entityId: row.entityId ?? row.entity_id, leadId: row.leadId ?? row.lead_id ?? null, requirementId: row.requirementId ?? row.requirement_id ?? null, followupId: row.followupId ?? row.followup_id ?? null, actionUrl: row.actionUrl ?? row.action_url ?? null, title: row.title, message: row.message, metadata: row.metadata ?? {}, readAt: row.readAt ?? row.read_at ?? null, createdAt: row.createdAt ?? row.created_at }, exceptions };
  }
  if (table === 'file_metadata') {
    const storageKey = string(row, 'storageKey', 'storage_key') ?? '';
    const uploadedById = mapReference(maps.users, string(row, 'uploadedById', 'uploaded_by_id'), 'UNMATCHED_USER', table, legacyId, 'uploadedById', exceptions);
    const storageKind = storageKey.startsWith('linked/') ? 'EXTERNAL_LINK' : 'NONE';
    return { targetTable: 'sales_crm_files', target: { legacyId, storageKind, storageKey, fileName: row.fileName ?? row.file_name, mimeType: row.mimeType ?? row.mime_type, sizeBytes: String(row.sizeBytes ?? row.size_bytes), url: storageKind === 'EXTERNAL_LINK' ? row.url ?? null : null, uploadedById, legacyUploadedById: uploadedById ? null : string(row, 'uploadedById', 'uploaded_by_id'), createdAt: row.createdAt ?? row.created_at }, exceptions };
  }
  const targetTable = TARGET_TABLES[table] ?? `sales_crm_${table}`;
  const target: JsonObject = { legacyId };
  for (const [key, value] of Object.entries(row)) if (key !== 'id') target[camelKey(key)] = value;
  const legacyReferences: Record<string, JsonValue> = {};
  for (const field of Object.keys(target)) {
    if (USER_REFERENCE_FIELDS.has(field)) {
      const sourceId = typeof target[field] === 'string' ? target[field] as string : null;
      target[field] = mapReference(maps.users, sourceId, 'UNMATCHED_USER', table, legacyId, field, exceptions);
      if (sourceId && target[field] === null) legacyReferences[field] = sourceId;
    } else if (/DepartmentId$/.test(field)) {
      const sourceId = typeof target[field] === 'string' ? target[field] as string : null;
      target[field] = mapReference(maps.departments, sourceId, 'UNMATCHED_DEPARTMENT', table, legacyId, field, exceptions);
      if (sourceId && target[field] === null) legacyReferences[field] = sourceId;
    } else if (/TeamId$/.test(field)) {
      const sourceId = typeof target[field] === 'string' ? target[field] as string : null;
      target[field] = mapReference(maps.teams, sourceId, 'UNMATCHED_TEAM', table, legacyId, field, exceptions);
      if (sourceId && target[field] === null) legacyReferences[field] = sourceId;
    } else if (ENTITY_REFERENCE_FIELDS.has(field) && typeof target[field] === 'string') {
      checkSourceReference(referenceIndex, target[field] as string, table, legacyId, field, ENTITY_REFERENCE_TABLES[field], exceptions);
      legacyReferences[field] = target[field];
      delete target[field];
    }
  }
  if (Object.keys(legacyReferences).length) target.legacyReferences = legacyReferences;
  return { targetTable, target, exceptions };
}
