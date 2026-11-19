export const SNAPSHOT_FORMAT = 'apex-sales-crm-snapshot' as const;
export const SNAPSHOT_VERSION = 1 as const;
export const MAP_FORMAT = 'apex-sales-crm-approved-maps' as const;
export const MAP_VERSION = 1 as const;
export const REPORT_FORMAT = 'apex-sales-crm-dry-run-report' as const;
export const REPORT_VERSION = 1 as const;
export const CANDIDATE_FORMAT = 'apex-sales-crm-map-candidates' as const;
export const CANDIDATE_VERSION = 1 as const;

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export interface SnapshotTableManifest {
  name: string;
  file: string;
  rowCount: number;
  sha256: string;
}

export interface SnapshotMigrationManifest {
  migrationName: string;
  finishedAt: string | null;
  rolledBackAt: string | null;
}

export interface SnapshotManifest {
  format: typeof SNAPSHOT_FORMAT;
  version: typeof SNAPSHOT_VERSION;
  label: string;
  createdAt: string;
  sourceSchema: string;
  prismaMigrations: SnapshotMigrationManifest[];
  tables: SnapshotTableManifest[];
  snapshotSha256: string;
}

export interface ApprovedUserMap {
  legacyUserId: string;
  apexUserId: string | null;
  matchMethod: 'EMAIL' | 'MANUAL' | 'UNMATCHED';
}

export interface ApprovedDepartmentMap {
  legacyDepartmentId: string;
  apexDepartmentId: string | null;
  matchMethod: 'CODE' | 'NAME' | 'MANUAL' | 'UNMATCHED';
}

export interface ApprovedTeamMap {
  legacyTeamId: string;
  legacyDepartmentId: string;
  apexTeamId: string | null;
  matchMethod: 'NAME' | 'MANUAL' | 'UNMATCHED';
}

export interface ApprovedMapsDocument {
  format: typeof MAP_FORMAT;
  version: typeof MAP_VERSION;
  snapshotSha256: string;
  targetCatalogueSha256: string;
  approvedById: string;
  approvedAt: string;
  users: ApprovedUserMap[];
  departments: ApprovedDepartmentMap[];
  teams: ApprovedTeamMap[];
  mapsSha256: string;
}

export interface TargetCatalogue {
  format: 'apex-sales-crm-target-catalogue';
  version: 1;
  users: Array<{ id: string; email: string }>;
  departments: Array<{ id: string; code: string | null; name: string }>;
  teams: Array<{ id: string; departmentId: string; name: string }>;
}

export interface CandidateMapDocument {
  format: typeof CANDIDATE_FORMAT;
  version: typeof CANDIDATE_VERSION;
  snapshotSha256: string;
  targetCatalogueSha256: string;
  generatedAt: string;
  users: Array<{ legacyUserId: string; candidateApexUserId: string | null; matchMethod: 'EMAIL' | 'UNMATCHED' | 'AMBIGUOUS'; ambiguousCandidateIds: string[] }>;
  departments: Array<{ legacyDepartmentId: string; candidateApexDepartmentId: string | null; matchMethod: 'CODE' | 'NAME' | 'UNMATCHED' | 'AMBIGUOUS'; ambiguousCandidateIds: string[] }>;
  teams: Array<{ legacyTeamId: string; legacyDepartmentId: string; candidateApexTeamId: string | null; matchMethod: 'NAME' | 'UNMATCHED' | 'AMBIGUOUS'; ambiguousCandidateIds: string[] }>;
  candidateSha256: string;
}

export type MigrationExceptionType =
  | 'UNMATCHED_USER'
  | 'UNMATCHED_DEPARTMENT'
  | 'UNMATCHED_TEAM'
  | 'ORPHAN_REFERENCE'
  | 'CHECK_VIOLATION'
  | 'BROKEN_FILE_LINK'
  | 'DUPLICATE_UNIQUE'
  | 'OTHER';

export interface DryRunException {
  type: MigrationExceptionType;
  sourceTable: string;
  legacyId: string | null;
  field?: string;
  referenceHash?: string;
  reason: string;
}

export interface DryRunDuplicate {
  entityType: string;
  matchKind: 'PHONE' | 'EMAIL' | 'COMPANY' | 'GST';
  matchKeyHash: string;
  recordIds: string[];
}

export interface DryRunReport {
  format: typeof REPORT_FORMAT;
  version: typeof REPORT_VERSION;
  mode: 'DRY_RUN';
  snapshotLabel: string;
  snapshotSha256: string;
  mapsSha256: string;
  targetCatalogueSha256: string;
  generatedAt: string;
  sourceCounts: Record<string, number>;
  plannedCounts: Record<string, number>;
  skippedCounts: Record<string, number>;
  sourceChecksums: Record<string, string>;
  targetChecksums: Record<string, string>;
  aggregates: {
    leadStages: Record<string, number>;
    requirementStatuses: Record<string, number>;
    dealStages: Record<string, number>;
    followupStatuses: Record<string, number>;
    dealValue: string;
  };
  exceptions: DryRunException[];
  exceptionCounts: Record<string, number>;
  exceptionsTruncated: boolean;
  duplicateCandidates: DryRunDuplicate[];
  duplicateCandidatesTruncated: boolean;
  guarantees: {
    databaseWrites: 0;
    outboundAttempts: 0;
    apexNotificationsCreated: 0;
    realtimeEventsEmitted: 0;
  };
}

export const SOURCE_TABLES = [
  'departments', 'teams', 'functions', 'roles', 'permissions', 'role_permissions', 'users', 'user_functions',
  'user_permission_overrides', 'audit_logs', 'leads', 'lead_phones', 'lead_activities', 'followups',
  'lead_notes', 'requirements', 'requirement_trainers', 'requirement_activities', 'requirement_notes',
  'requirement_trainer_matches', 'trainer_invitations', 'requirement_ownership_history', 'lead_access_grants',
  'ownership_transfer_requests', 'ownership_transfer_approvals', 'lead_ownership_history', 'domain_events',
  'notifications', 'deals', 'lead_column_preferences', 'client_master', 'contact_master', 'trainer_master',
  'client_trainers', 'client_activities', 'client_followups', 'client_notes', 'trainer_activities',
  'trainer_feedback', 'requirement_documents', 'trainer_documents', 'vendor_master', 'service_line_master',
  'lead_master_records', 'file_metadata', 'import_batches', 'data_export_logs', 'crm_configurations',
  'company_profiles', 'backup_history',
] as const;

export type SourceTable = (typeof SOURCE_TABLES)[number];

export const FORBIDDEN_SOURCE_TABLES = new Set(['sessions', 'password_reset_tokens']);
