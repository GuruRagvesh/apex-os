// Sales CRM — the six lead reports of Analytics and Reports (2026-12-08): `/api/sales-crm/analytics/lead-reports*`. The server decides
// scope, people, every figure and every record; nothing is widened or recalculated here.

import { api, unwrap as r } from '@apex/shared-auth';

export type LeadReportSlug = 'follow-up-analysis' | 'leads-no-contact' | 'stage-changes' | 'duplicates' | 'leads-no-information' | 'sources' | 'first-contact' | 'leads-no-task' | 'activity' | 'new-leads';
export type DuplicateField = 'poc' | 'email' | 'phone' | 'linkedin';

export interface ReportDateValue { preset?: string; date?: string; from?: string; to?: string }

/** Every list is a multi-selection: absent or empty means "all". */
export interface LeadReportFilters {
  created?: ReportDateValue;
  activity?: ReportDateValue;
  personIds?: string[];
  ownerIds?: string[];
  stages?: string[];
  /** Lead Stage Change Report: the stage range From → To. */
  stageFrom?: string[];
  stageTo?: string[];
  /** Leads with Incomplete Information: the data fields that count as missing (none = all). */
  dataFields?: string[];
  /** The Add Activity types counted (none = all). */
  activityTypes?: string[];
  /** Activity Report: the previous names under "Other" in Activity Type. */
  activityKinds?: ActivityKind[];
  sources?: string[];
  leadName?: string;
  status?: 'not-contacted' | 'contacted' | 'all';
  sort?: 'asc' | 'desc';
  view?: 'person' | 'stage';
  /** Contact Report: First Contact or Last Contact. */
  contact?: 'first' | 'last';
  field?: DuplicateField;
}

export interface LeadReportOptions {
  scopeLevel: string;
  people: Array<{ id: string; name: string }>;
  stages: string[];
  sources: string[];
  activityTypes: string[];
  /** Older names still on records, shown under "Other". */
  otherActivityTypes: string[];
  datePresets: Array<{ key: string; label: string }>;
  capabilities: { merge: boolean; delete: boolean; export: boolean };
  email: { available: boolean };
}

export interface Paged<T> { total: number; offset: number; pageSize: number; records: T[] }

export interface LeadRecord { leadId: string; lead: string; owner: string; stage: string; source: string; createdAt: string | null }
export interface ActivityRecord { id: string; leadId: string; lead: string; activityType: string; performedBy: string; occurredAt: string | null }
export interface TransitionRecord { id: string; leadId: string; lead: string; previousStage: string; newStage: string; currentStage: string; ownerAtTransition: string; changedBy: string; changedAt: string | null }
export interface LeadDetailRecord { leadId: string; lead: string; score: number | null; stage: string; modifiedAt: string | null; source: string; createdAt: string | null; lastActivity: { type: string; at: string | null } | null }
export interface DuplicateMember { leadId: string; lead: string; company: string; owner: string; stage: string; createdAt: string | null; matchingValue: string }

interface BuildBase { report: LeadReportSlug; builtAt: string; scopeLevel: string; applied: { created: string; activity: string; timezone: string } }

export interface FollowUpAnalysisRow { personId: string; name: string; totalLeads: number; leadsWithActivity: number; activities: number; leadsContactedByEmail: number | null; emails: number | null; notContacted: number }
export interface FollowUpAnalysisResult extends BuildBase { rows: FollowUpAnalysisRow[]; totals: Omit<FollowUpAnalysisRow, 'personId' | 'name'>; email: { available: boolean; message?: string } }
export interface NoContactRecord { leadId: string; lead: string; status: 'Contacted' | 'Not Contacted'; stage: string; lastStageChangeAt: string | null; lastActivityAt: string | null; source: string }
export interface NoContactResult extends BuildBase, Paged<NoContactRecord> { counts: { notContacted: number; contacted: number; all: number }; status: 'not-contacted' | 'contacted' | 'all' }
/** Lead Stage Change Report (2026-12-09): one row per lead owner; `stages` lists only the stages moved into (count above 0). */
export interface StageCount { stage: string; count: number }
export interface StageChangeRow { key: string; label: string; leads: number; changes: number; created: number; stages: StageCount[] }
export interface StageChangeResult extends BuildBase { rows: StageChangeRow[]; totals: { leads: number; changes: number; created: number; stages: StageCount[] } }
export interface DuplicateRow { groupId: string; value: string; restricted: boolean; count: number }
export interface DuplicatesResult extends BuildBase, Paged<DuplicateRow> { field: DuplicateField; fieldLabel: string; totals: { groups: number; leads: number } }
export interface IncompleteRecord { leadId: string; lead: string; createdAt: string | null; missing: string[]; owner: string; lastActivity: { type: string; at: string | null } | null; source: string }
/** Leads with No Task (2026-12-10): leads still at Created that nobody has worked on. */
/** One row per person (lead owner): the count of leads with no task, the newest one's creation and the newest activity on them. */
export interface NoTaskRecord { key: string; label: string; leads: number; createdAt: string | null; lastActivity: { type: string; at: string | null } }
export interface NoTaskResult extends BuildBase, Paged<NoTaskRecord> { totals: { leads: number } }
/** Contact Report (2026-12-09): one row per lead. */
export interface ContactRecord { leadId: string; lead: string; owner: string; createdAt: string | null; stage: string; lastActivity: { type: string; at: string | null }; firstActivity: { type: string; at: string | null } | null; timeToFirstContact: string | null }
/** First Contact (2026-12-10): one lead owner's average time from creation to first contact. */
export interface ContactOwnerRow { key: string; label: string; leads: number; averageMs: number; average: string }
export interface ContactResult extends BuildBase, Paged<ContactRecord> { view: 'first' | 'last'; totals: { leads: number; averageMs: number; average: string }; owners: ContactOwnerRow[] }
export interface IncompleteResult extends BuildBase, Paged<IncompleteRecord> { totals: { leads: number } }
export interface SourceRow { key: string; source: string; totalLeads: number; stages: Array<{ stage: string; leads: number }> | null }
export interface SourceResult extends BuildBase { rows: SourceRow[]; totals: { distinctLeads: number; multiSourceLeads: number }; stageApplied: boolean; detail: Paged<LeadDetailRecord> | null }

/** Activity Report (2026-12-10): the kinds of work it counts. */
export type ActivityKind = 'stage-change' | 'activity' | 'follow-up' | 'follow-up-done' | 'requirement'
  | 'note' | 'follow-up-edited' | 'lead-created' | 'lead-edited' | 'owner-changed' | 'requirement-edited' | 'merged';
/** One row per user (who did the work): unique leads, all activities, the newest lead's creation and the newest activity. */
export interface ActivityReportRow { key: string; label: string; leads: number; activities: number; created: number; createdAt: string | null; lastActivity: { type: string; at: string | null }; stages: StageCount[] }
/** A current-stage count of unique leads (Created left out). */
export interface StageCount { stage: string; count: number }
export interface ActivityReportResult extends BuildBase, Paged<ActivityReportRow> { kinds: ActivityKind[]; totals: { activities: number; leads: number; created: number; stages: StageCount[] } }
/** New Lead Addition Report (2026-12-10): one row per lead added, newest first. */
export interface NewLeadRecord { leadId: string; lead: string; company: string; createdAt: string | null; createdBy: string; stage: string; source: string }
export interface NewLeadsResult extends BuildBase, Paged<NewLeadRecord> { totals: { leads: number } }
export type LeadReportResult = NewLeadsResult | ActivityReportResult | FollowUpAnalysisResult | NoContactResult | StageChangeResult | DuplicatesResult | IncompleteResult | SourceResult | ContactResult | NoTaskResult;

export type LeadReportRecords =
  | ({ kind: 'leads' } & Paged<LeadRecord>)
  | ({ kind: 'activities' } & Paged<ActivityRecord>)
  | ({ kind: 'stage-changes' } & Paged<TransitionRecord>)
  | ({ kind: 'lead-detail' } & Paged<LeadDetailRecord>)
  | { kind: 'duplicate-group'; groupId: string; field: DuplicateField; fieldLabel: string; value: string; count: number; records: DuplicateMember[] };

export interface RecordsRequest { metric: string; row?: string; stage?: string; offset?: number }

export interface MergePreview {
  survivor: { leadId: string; lead: string; company: string };
  merged: Array<{ leadId: string; lead: string; company: string; moves: Record<string, number>; pendingTransfer: boolean }>;
  conflicts: Array<{ field: string; kept: string; differing: Array<{ leadId: string; lead: string; value: string }> }>;
  retained: { activities: number; followups: number; notes: number; requirements: number; deals: number };
  blocked: string | null;
}

const base = '/sales-crm/analytics/lead-reports';

export const salesCrmLeadReportsApi = {
  options: (signal?: AbortSignal) => r<LeadReportOptions>(api.get(`${base}/options`, { signal })),
  build: <T extends LeadReportResult>(slug: LeadReportSlug, filters: LeadReportFilters & { offset?: number }, signal?: AbortSignal) =>
    r<T>(api.post(`${base}/${encodeURIComponent(slug)}/build`, filters, { signal })),
  records: (slug: LeadReportSlug, filters: LeadReportFilters, request: RecordsRequest, signal?: AbortSignal) =>
    r<LeadReportRecords>(api.post(`${base}/${encodeURIComponent(slug)}/records`, { filters, ...request }, { signal })),
  exportDuplicates: (field: DuplicateField) => r<{ fileName: string; csv: string; rowCount: number }>(api.post(`${base}/duplicates/export`, { field })),
  mergePreview: (body: { field: DuplicateField; key: string; survivorId: string; mergeIds: string[] }) => r<MergePreview>(api.post(`${base}/duplicates/merge-preview`, body)),
  merge: (body: { field: DuplicateField; key: string; survivorId: string; mergeIds: string[] }) => r<{ survivorId: string; mergedIds: string[]; moved: Record<string, number> }>(api.post(`${base}/duplicates/merge`, body)),
  deleteLeads: (body: { field: DuplicateField; key: string; leadIds: string[] }) => r<{ deleted: string[] }>(api.post(`${base}/duplicates/delete`, body)),
};

/** Share links for one lead report (22 Dec 2026): anyone with the link opens the report as a web page, without signing in. */
export interface ReportShareLink { id: string; token?: string; slug: LeadReportSlug; createdAt?: string; expiresAt: string }
const shares = '/sales-crm/analytics/report-shares';
export const salesCrmReportSharesApi = {
  create: (body: { slug: LeadReportSlug; title: string; expiresInDays: 1 | 7 | 30 }) => r<ReportShareLink & { token: string }>(api.post(shares, body)),
  mine: (slug: LeadReportSlug, signal?: AbortSignal) => r<ReportShareLink[]>(api.get(shares, { params: { slug }, signal })),
  revoke: (id: string) => r<{ id: string; revoked: boolean }>(api.delete(`${shares}/${encodeURIComponent(id)}`)),
};

export interface SharedReportMeta { slug: LeadReportSlug; title: string; sharedBy: string; expiresAt: string }
/** The shared page's data, read with the link's token (no sign-in). Same shapes as the signed-in report. */
export const salesCrmSharedReportApi = (token: string) => {
  const at = `/public/sales-crm/shared-reports/${encodeURIComponent(token)}`;
  return {
    meta: (signal?: AbortSignal) => r<SharedReportMeta>(api.get(at, { signal })),
    options: (signal?: AbortSignal) => r<LeadReportOptions>(api.get(`${at}/options`, { signal })),
    build: <T extends LeadReportResult>(_slug: LeadReportSlug, filters: LeadReportFilters & { offset?: number }, signal?: AbortSignal) => r<T>(api.post(`${at}/build`, filters, { signal })),
    records: (_slug: LeadReportSlug, filters: LeadReportFilters, request: RecordsRequest, signal?: AbortSignal) =>
      r<LeadReportRecords>(api.post(`${at}/records`, { filters, ...request }, { signal })),
  };
};
