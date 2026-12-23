// Sales CRM — team Dashboard and Analytics reports HTTP API (2026-12-07): `/api/sales-crm/dashboard/team*` and
// `/api/sales-crm/analytics/reports*`. The server decides scope, people, every figure and every record; nothing is widened here.

import { api, unwrap as r } from '@apex/shared-auth';

/** The shared filter bar: Date (preset + its date / from / to), Person, Stage, Source. */
export interface TeamFilterParams {
  datePreset?: string;
  date?: string;
  from?: string;
  to?: string;
  personId?: string;
  stage?: string;
  /** The Dashboard's Activity Type: Add Activity types, and `kind:` names from "Other". */
  activityType?: string;
  source?: string;
}

export type TeamPanelId = 'leads-by-person' | 'funnel' | 'calls-by-person' | 'new-leads' | 'stage-changes' | 'activities';

export type ResolvedRange =
  | { status: 'ok'; preset: string; label: string; from: string; to: string; toExclusive: string; timezone: string }
  | { status: 'pending'; preset: string; label: string; timezone: string; message: string };

export interface TeamFilterOptions {
  scopeLevel: string;
  people: Array<{ id: string; name: string }>;
  stages: string[];
  activityTypes: string[];
  sources: string[];
  datePresets: Array<{ key: string; label: string }>;
}

export interface PersonRow { personId: string | null; personName: string; inScopeDirectory: boolean; count: number; leads?: number; extra?: Record<string, number> }

export interface KpiCard { value: number | null; drill: Record<string, string> | null; confirmed: boolean; period?: string; pending?: boolean }

export interface TeamDashboardResponse {
  snapshotAt: string;
  scopeLevel: string;
  range: ResolvedRange;
  filters: { date: string; person: string | null; stage: string | null; source: string | null };
  kpis: { totalLeads: KpiCard; activeLeads: KpiCard; newLeads: KpiCard; overdueFollowups: KpiCard };
  panels: null | {
    leadsByPerson: { basis: string; rows: PersonRow[]; total: number };
    funnel: { basis: string; rows: Array<{ stage: string; leads: number; configured: boolean }> };
    callsByPerson: { basis: string; rows: PersonRow[]; done: number; planned: number };
    newLeads: { basis: string; total: number; rows: Array<Record<string, string>>; byCreator: Array<{ personId: string | null; personName: string; count: number }> };
    stageChanges: { basis: string; rows: PersonRow[]; total: number };
    activities: { basis: string; rows: PersonRow[]; total: number; leads: number; label: string };
  };
}

/** The clicked column of a person table: Done or Planned calls, or the leads behind the stage changes / activities. */
export type TeamRecordsMeasure = "done" | "planned" | "leads";
export interface TeamRecordsResponse {
  panel: TeamPanelId;
  status: 'ok' | 'pending';
  range: ResolvedRange;
  total: number;
  offset?: number;
  pageSize?: number;
  label?: string;
  done?: number;
  planned?: number;
  pending?: number;
  records: Array<Record<string, string | number | null>>;
}

export interface ReportDefinition { slug: string; title: string; definition: string; dateBasis: string; person: string; status: 'ready' | 'partial' | 'pending'; openQuestions: string[] }

export interface ReportResponse {
  report: ReportDefinition;
  status: 'ok' | 'partial' | 'pending' | 'date-pending';
  snapshotAt: string;
  scopeLevel: string;
  range: ResolvedRange;
  filters: { date: string; person: string | null; stage: string | null; source: string | null };
  dateApplied?: boolean;
  basis?: 'scheduled' | 'completed' | 'overdue';
  summary?: Record<string, number | string>;
  total?: number;
  offset?: number;
  pageSize?: number;
  records?: Array<Record<string, string | number | null>>;
  byPerson?: PersonRow[];
  byType?: Array<{ type: string; count: number; leads: number }>;
  byTransition?: Array<{ transition: string; count: number; leads: number }>;
  byCreator?: Array<{ personId: string | null; personName: string; count: number }>;
  byStage?: Array<{ stage: string; leads: number; configured: boolean; percent: number }>;
  byGroup?: Array<{ group: string; meaning: string; stages: string[]; leads: number }>;
  bySource?: Array<{ source: string; leads: number }>;
  pendingMeasures?: string[];
}

/** One item of the Analytics and Reports directory (2026-12-08). Built-in items have no owner and no edit, delete, share or schedule. */
export interface DirectoryItem {
  id: string;
  kind: 'report' | 'analytics';
  key: string;
  title: string;
  builtIn: boolean;
  ownerId: string | null;
  canEdit: boolean;
  canDelete: boolean;
  canShare: boolean;
  canSchedule: boolean;
}

/** The caller's own likes, pins and hidden items (item ids). */
export interface DirectoryPreferences {
  liked: string[];
  pinned: string[];
  hidden: string[];
}

export interface DirectoryResponse {
  items: DirectoryItem[];
  preferences: DirectoryPreferences;
}

export interface DirectoryPreferenceChange {
  ids: string[];
  liked?: boolean;
  pinned?: boolean;
  hidden?: boolean;
}

/** Only the keys that hold a value are sent. */
function clean(params: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.entries(params).filter(([, value]) => (typeof value === 'string' && value !== '') || typeof value === 'number').map(([k, v]) => [k, String(v)]));
}

export const salesCrmTeamDashboardApi = {
  options: (signal?: AbortSignal) => r<TeamFilterOptions>(api.get('/sales-crm/dashboard/team/options', { signal })),
  /** The report pages' filter choices, for everyone who holds Sales Reports (the team Dashboard's own need its action). */
  reportOptions: (signal?: AbortSignal) => r<TeamFilterOptions>(api.get('/sales-crm/analytics/report-options', { signal })),
  dashboard: (params: TeamFilterParams, signal?: AbortSignal) => r<TeamDashboardResponse>(api.get('/sales-crm/dashboard/team', { params: clean({ ...params }), signal })),
  records: (panel: TeamPanelId, params: TeamFilterParams & { subjectId?: string; subjectStage?: string; measure?: TeamRecordsMeasure; offset?: number }, signal?: AbortSignal) =>
    r<TeamRecordsResponse>(api.get(`/sales-crm/dashboard/team/records/${encodeURIComponent(panel)}`, { params: clean({ ...params }), signal })),
  report: (slug: string, params: TeamFilterParams & { basis?: string; offset?: number }, signal?: AbortSignal) =>
    r<ReportResponse>(api.get(`/sales-crm/analytics/reports/${encodeURIComponent(slug)}`, { params: clean({ ...params }), signal })),
  directory: (signal?: AbortSignal) => r<DirectoryResponse>(api.get('/sales-crm/analytics/directory', { signal })),
  updateDirectoryPreferences: (change: DirectoryPreferenceChange) => r<DirectoryResponse>(api.patch('/sales-crm/analytics/directory/preferences', change)),
  /** Deletes report definitions the caller owns. The server refuses built-in items; no CRM record is ever deleted. */
  deleteDirectoryItems: (ids: string[]) => r<DirectoryResponse>(api.post('/sales-crm/analytics/directory/delete', { ids })),
};
