'use client';

// Sales CRM access in Users & Roles (Phase 0C/0D/0E).
//
// Everything shown here comes from the backend evaluator: the effective
// summary, the stored configuration, the audit history and the requests.
// Admin and Super Admin edit directly (reason required for any grant,
// denial or override). Managers and Team Leads raise a request for people in
// their own scope. Nobody else sees controls. The backend enforces all of it
// again; hiding a control here is only a convenience.

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Clock, History, Mail, ShieldCheck, ShieldOff, Send } from 'lucide-react';
import {
  SALES_CRM_FUNCTION_IDS,
  SALES_CRM_SOURCE_LABEL,
  SALES_CRM_STATUS_LABEL,
  functionLabel,
  salesCrmAccessApi,
  useSalesCrmAccess,
  type SalesCrmAccessConfigInput,
  type SalesCrmEntitlementSummary,
} from '@apex/sales-crm-shared/api';
import { teamsApi } from '@apex/workforce-teams/api';
import { departmentsApi } from '@apex/core-organization-departments/api';
import { useAuthStore } from '@apex/core-identity';
import { Select } from '@apex/shared-ui';

export type CrmMode = 'NONE' | 'DERIVED' | 'GRANT' | 'DENY';

export interface CrmFormValue {
  mode: CrmMode;
  functions: string[];
  startsAt: string;
  expiresAt: string;
  scopeLevel: '' | 'COMPANY' | 'DEPARTMENT' | 'TEAM' | 'OWN';
  scopeDepartmentIds: string[];
  scopeTeamIds: string[];
  actionOverrides: Array<{ action: string; effect: 'ALLOW' | 'DENY' }>;
  reason: string;
}

export const EMPTY_CRM_FORM: CrmFormValue = {
  mode: 'NONE', functions: [], startsAt: '', expiresAt: '', scopeLevel: '', scopeDepartmentIds: [], scopeTeamIds: [], actionOverrides: [], reason: '',
};

const MODE_LABEL: Record<CrmMode, string> = {
  NONE: 'No Sales CRM settings (role and department decide)',
  DERIVED: 'Use department access, with these functions',
  GRANT: 'Grant access',
  DENY: 'Deny access (overrides the department)',
};

/** YYYY-MM-DD of an instant in this browser's calendar (the company calendar for staff). */
const localDay = (v: unknown): string => {
  if (typeof v !== 'string' || !v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const fmt = (iso: string | null | undefined) => {
  if (!iso) return '';
  try { return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(iso)); } catch { return iso.slice(0, 10); }
};

/** The form value as the backend input. NONE means "no profile". */
export function crmFormToInput(v: CrmFormValue): SalesCrmAccessConfigInput | null {
  if (v.mode === 'NONE') return null;
  return {
    mode: v.mode,
    functions: v.mode === 'DENY' ? [] : v.functions,
    startsAt: v.mode === 'DERIVED' ? null : v.startsAt || null,
    expiresAt: v.mode === 'DERIVED' ? null : v.expiresAt || null,
    scopeLevel: v.mode === 'DENY' ? null : (v.scopeLevel || null),
    scopeDepartmentIds: v.scopeLevel === 'DEPARTMENT' ? v.scopeDepartmentIds : [],
    scopeTeamIds: v.scopeLevel === 'TEAM' ? v.scopeTeamIds : [],
    actionOverrides: v.mode === 'DENY' ? [] : v.actionOverrides,
    reason: v.reason.trim() || null,
  };
}

/** Whether the current form needs a reason before it can be saved. */
export function crmNeedsReason(v: CrmFormValue): boolean {
  return v.mode === 'GRANT' || v.mode === 'DENY' || !!v.scopeLevel || v.actionOverrides.length > 0;
}

function profileToForm(profile: any): CrmFormValue {
  if (!profile || profile.endedAt) return { ...EMPTY_CRM_FORM };
  return {
    mode: profile.mode,
    functions: [...(profile.functions ?? [])],
    startsAt: localDay(profile.startsAt),
    // Stored expiry is the exclusive end; the form shows the last day.
    expiresAt: localDay(profile.expiresAt ? new Date(new Date(profile.expiresAt).getTime() - 1).toISOString() : ''),
    scopeLevel: profile.scopeLevel ?? '',
    scopeDepartmentIds: [...(profile.scopeDepartmentIds ?? [])],
    scopeTeamIds: [...(profile.scopeTeamIds ?? [])],
    actionOverrides: [...(profile.actionOverrides ?? [])],
    reason: '',
  };
}

// ── Badges and summary ─────────────────────────────────────────────────────

export function CrmStatusBadge({ e }: { e: SalesCrmEntitlementSummary | null | undefined }) {
  if (!e) return null;
  const tone = e.hasWorkspaceAccess
    ? 'bg-emerald-100 text-emerald-800 ring-emerald-200 dark:bg-emerald-400/15 dark:text-emerald-200'
    : e.status === 'SCHEDULED'
      ? 'bg-blue-100 text-blue-800 ring-blue-200 dark:bg-blue-400/15 dark:text-blue-200'
      : e.status === 'EXPLICIT_DENY' || e.status === 'EXPIRED'
        ? 'bg-red-100 text-red-800 ring-red-200 dark:bg-red-400/15 dark:text-red-200'
        : 'bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-300/15 dark:text-slate-200';
  const label = e.hasWorkspaceAccess
    ? (e.accessSource === 'TEMPORARY_GRANT' ? 'Temporary' : e.accessSource === 'DEPARTMENT_DEFAULT' ? 'Inherited' : 'Active')
    : SALES_CRM_STATUS_LABEL[e.status] ?? e.status;
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${tone}`}>{label}</span>;
}

export function CrmEntitlementSummary({ e, title = 'Effective Sales CRM access' }: { e: SalesCrmEntitlementSummary | null | undefined; title?: string }) {
  if (!e) return <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Not evaluated yet.</p>;
  return (
    <div className="rounded-lg p-3 text-sm space-y-1.5" style={{ border: '1px solid var(--border-secondary)' }} aria-live="polite">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</span>
        <CrmStatusBadge e={e} />
        {e.scope.overridden && <span className="rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-violet-200 bg-violet-100 text-violet-800 dark:bg-violet-400/15 dark:text-violet-200">Scope override</span>}
      </div>
      <p style={{ color: 'var(--text-secondary)' }}>
        {e.hasWorkspaceAccess ? 'Can open the Sales CRM workspace' : 'Cannot open the Sales CRM workspace'}
        {' · '}Source: {SALES_CRM_SOURCE_LABEL[e.accessSource] ?? e.accessSource}
      </p>
      <p style={{ color: 'var(--text-secondary)' }}>Functions: {e.functions.length ? e.functions.map(functionLabel).join(', ') : 'None'}</p>
      <p style={{ color: 'var(--text-secondary)' }}>Visibility: {e.scope.level}</p>
      {(e.startsAt || e.expiresAt) && (
        <p style={{ color: 'var(--text-secondary)' }}>
          {e.startsAt ? `From ${fmt(e.startsAt)}` : 'From now'}{e.expiresAt ? ` until ${fmt(new Date(new Date(e.expiresAt).getTime() - 1).toISOString())}` : ', no expiry'}
        </p>
      )}
    </div>
  );
}

// ── The editor (Create User, Edit User, User Detail, requests) ───────────────

export function CrmAccessEditor({
  value,
  onChange,
  isAdmin,
  departmentIdForTeams,
  requestMode = false,
  idPrefix,
}: {
  value: CrmFormValue;
  onChange: (next: CrmFormValue) => void;
  isAdmin: boolean;
  departmentIdForTeams?: string | null;
  requestMode?: boolean;
  idPrefix: string;
}) {
  const set = (patch: Partial<CrmFormValue>) => onChange({ ...value, ...patch });
  const { data: catalog } = useQuery({ queryKey: ['sales-crm-access', 'catalog'], queryFn: () => salesCrmAccessApi.catalog(), staleTime: 3_600_000 });
  const { data: departments } = useQuery({ queryKey: ['departments'], queryFn: () => departmentsApi.getAll() as Promise<any[]>, enabled: (isAdmin || requestMode) && value.scopeLevel === 'DEPARTMENT' });
  const { data: teams } = useQuery({ queryKey: ['teams', departmentIdForTeams ?? 'all'], queryFn: () => teamsApi.getAll(undefined) as Promise<any[]>, enabled: (isAdmin || requestMode) && value.scopeLevel === 'TEAM' });
  const toggleFn = (id: string) => set({ functions: value.functions.includes(id) ? value.functions.filter((f) => f !== id) : [...value.functions, id] });
  const modes: CrmMode[] = requestMode ? ['GRANT', 'DERIVED', 'DENY'] : ['NONE', 'DERIVED', 'GRANT', 'DENY'];
  const actions = (catalog?.actions ?? []).filter((a) => a.id !== 'crm.workspace.open');

  return (
    <fieldset className="space-y-3">
      <legend className="sr-only">Sales CRM access</legend>
      <div>
        <label className="apex-label" htmlFor={`${idPrefix}-crm-mode`}>Access</label>
        <Select id={`${idPrefix}-crm-mode`} className="w-full" triggerClassName="apex-select w-full" value={value.mode} onChange={(e) => set({ mode: e.target.value as CrmMode })}>
          {modes.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
        </Select>
      </div>

      {(value.mode === 'GRANT' || value.mode === 'DERIVED') && (
        <div role="group" aria-labelledby={`${idPrefix}-crm-fn-label`}>
          <div id={`${idPrefix}-crm-fn-label`} className="apex-label">Functions</div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {SALES_CRM_FUNCTION_IDS.map((id) => (
              <label key={id} className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-primary)' }}>
                <input type="checkbox" checked={value.functions.includes(id)} onChange={() => toggleFn(id)} />
                {functionLabel(id)}
              </label>
            ))}
          </div>
        </div>
      )}

      {value.mode !== 'NONE' && value.mode !== 'DERIVED' && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="apex-label" htmlFor={`${idPrefix}-crm-start`}>Starts on (optional)</label>
            <input id={`${idPrefix}-crm-start`} type="date" className="apex-input" value={value.startsAt} onChange={(e) => set({ startsAt: e.target.value })} />
          </div>
          <div>
            <label className="apex-label" htmlFor={`${idPrefix}-crm-end`}>Last day (optional)</label>
            <input id={`${idPrefix}-crm-end`} type="date" className="apex-input" value={value.expiresAt} min={value.startsAt || undefined} onChange={(e) => set({ expiresAt: e.target.value })} />
          </div>
        </div>
      )}

      {value.mode !== 'NONE' && value.mode !== 'DENY' && (isAdmin || requestMode) && (
        <div>
          <label className="apex-label" htmlFor={`${idPrefix}-crm-scope`}>Visibility {requestMode ? '(optional)' : 'override (Admin only)'}</label>
          <Select id={`${idPrefix}-crm-scope`} className="w-full" triggerClassName="apex-select w-full"value={value.scopeLevel} onChange={(e) => set({ scopeLevel: e.target.value as CrmFormValue['scopeLevel'], scopeDepartmentIds: [], scopeTeamIds: [] })}>
            <option value="">Role default</option>
            <option value="OWN">Own records</option>
            <option value="TEAM">Selected teams</option>
            <option value="DEPARTMENT">Selected departments</option>
            <option value="COMPANY">Whole company</option>
          </Select>
          {value.scopeLevel === 'DEPARTMENT' && (isAdmin || requestMode) && (
            <div className="mt-2 max-h-36 overflow-y-auto rounded-lg p-2 space-y-1" style={{ border: '1px solid var(--border-secondary)' }}>
              {(Array.isArray(departments) ? departments : []).map((d: any) => (
                <label key={d.id} className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-primary)' }}>
                  <input type="checkbox" checked={value.scopeDepartmentIds.includes(d.id)} onChange={() => set({ scopeDepartmentIds: value.scopeDepartmentIds.includes(d.id) ? value.scopeDepartmentIds.filter((x) => x !== d.id) : [...value.scopeDepartmentIds, d.id] })} />
                  {d.name}
                </label>
              ))}
            </div>
          )}
          {value.scopeLevel === 'TEAM' && (isAdmin || requestMode) && (
            <div className="mt-2 max-h-36 overflow-y-auto rounded-lg p-2 space-y-1" style={{ border: '1px solid var(--border-secondary)' }}>
              {(Array.isArray(teams) ? teams : (teams as any)?.teams ?? []).map((t: any) => (
                <label key={t.id} className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-primary)' }}>
                  <input type="checkbox" checked={value.scopeTeamIds.includes(t.id)} onChange={() => set({ scopeTeamIds: value.scopeTeamIds.includes(t.id) ? value.scopeTeamIds.filter((x) => x !== t.id) : [...value.scopeTeamIds, t.id] })} />
                  {t.name}
                </label>
              ))}
            </div>
          )}
        </div>
      )}

      {isAdmin && !requestMode && value.mode !== 'NONE' && value.mode !== 'DENY' && (
        <details className="rounded-lg p-2" style={{ border: '1px solid var(--border-secondary)' }}>
          <summary className="cursor-pointer text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Action overrides (Admin only, {value.actionOverrides.length})</summary>
          <div className="mt-2 space-y-1.5">
            {actions.map((a) => {
              const current = value.actionOverrides.find((o) => o.action === a.id)?.effect ?? '';
              return (
                <div key={a.id} className="flex items-center justify-between gap-2 text-sm">
                  <label htmlFor={`${idPrefix}-ov-${a.id}`} className="font-mono text-xs" style={{ color: 'var(--text-primary)' }}>{a.id}</label>
                  <Select
                    id={`${idPrefix}-ov-${a.id}`}
                    triggerClassName="apex-select text-xs"
                    align="right"
                    value={current}
                    onChange={(e) => {
                      const rest = value.actionOverrides.filter((o) => o.action !== a.id);
                      set({ actionOverrides: e.target.value ? [...rest, { action: a.id, effect: e.target.value as 'ALLOW' | 'DENY' }] : rest });
                    }}
                  >
                    <option value="">Default</option>
                    {!a.adminOnly && <option value="ALLOW">Allow</option>}
                    <option value="DENY">Deny</option>
                  </Select>
                </div>
              );
            })}
          </div>
        </details>
      )}

      {value.mode !== 'NONE' && (
        <div>
          <label className="apex-label" htmlFor={`${idPrefix}-crm-reason`}>Reason{crmNeedsReason(value) || requestMode ? ' *' : ''}</label>
          <textarea id={`${idPrefix}-crm-reason`} rows={2} className="apex-input" value={value.reason} maxLength={1000} onChange={(e) => set({ reason: e.target.value })} placeholder="Why this access is needed" />
        </div>
      )}
    </fieldset>
  );
}

/** Live preview from the backend for an unsaved person (Create User). */
export function NewUserCrmPreview({ roleId, departmentId, value }: { roleId: string; departmentId: string | null; value: CrmFormValue }) {
  const input = crmFormToInput(value);
  const key = JSON.stringify([roleId, departmentId, input]);
  const [debounced, setDebounced] = useState(key);
  useEffect(() => { const t = setTimeout(() => setDebounced(key), 350); return () => clearTimeout(t); }, [key]);
  const { data, error } = useQuery({
    queryKey: ['sales-crm-access', 'preview-new', debounced],
    queryFn: () => salesCrmAccessApi.previewNew(roleId, departmentId, input),
    enabled: !!roleId && debounced === key,
    retry: false,
  });
  if (!roleId) return <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Choose a role to see the effective Sales CRM access.</p>;
  if (error) return <p className="text-xs text-red-600">{(error as any)?.message ?? 'These Sales CRM settings are not valid.'}</p>;
  return <CrmEntitlementSummary e={data} title="Will have" />;
}

// ── User Detail / Edit User panel ───────────────────────────────────────────

const AUDIT_LABEL: Record<string, string> = {
  PROFILE_CREATED: 'Access settings created',
  PROFILE_CREATED_WITH_USER: 'Set when the account was created',
  PROFILE_UPDATED: 'Access settings changed',
  PROFILE_REMOVED: 'Access settings removed',
  REQUEST_SUBMITTED: 'Request submitted',
  REQUEST_CANCELLED: 'Request cancelled',
  REQUEST_REJECTED: 'Request rejected',
  REQUEST_APPROVED_APPLIED: 'Request approved and applied',
};

export function SalesCrmAccessPanel({ userId, compact = false }: { userId: string; compact?: boolean }) {
  const { user: me } = useAuthStore();
  const qc = useQueryClient();
  const role = me?.role?.name ?? '';
  const isAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';
  const canRequest = role === 'MANAGER' || role === 'TEAM_LEAD';

  const adminView = useQuery({ queryKey: ['sales-crm-access', 'user', userId], queryFn: () => salesCrmAccessApi.adminView(userId), enabled: isAdmin, retry: false });
  const audit = useQuery({ queryKey: ['sales-crm-access', 'audit', userId], queryFn: () => salesCrmAccessApi.audit(userId), enabled: isAdmin && !compact, retry: false });
  const requests = useQuery({ queryKey: ['sales-crm-access', 'requests', userId], queryFn: () => salesCrmAccessApi.userRequests(userId), enabled: isAdmin, retry: false });
  const invitation = useQuery({ queryKey: ['sales-crm-access', 'invitation', userId], queryFn: () => salesCrmAccessApi.invitationStatus(userId), enabled: isAdmin && !compact, retry: false });
  const requestable = useQuery({ queryKey: ['sales-crm-access', 'requestable', userId], queryFn: () => salesCrmAccessApi.requestable(userId), enabled: canRequest, retry: false });
  const myRequests = useQuery({ queryKey: ['sales-crm-access', 'mine'], queryFn: () => salesCrmAccessApi.myRequests(), enabled: canRequest && requestable.isSuccess, retry: false });

  const profile = adminView.data?.profile ?? null;
  const [form, setForm] = useState<CrmFormValue>(EMPTY_CRM_FORM);
  const [editing, setEditing] = useState(false);
  const [removeReason, setRemoveReason] = useState('');
  useEffect(() => { if (!editing) setForm(profileToForm(profile)); }, [profile, editing]);

  const refreshAll = async () => {
    await qc.invalidateQueries({ queryKey: ['sales-crm-access'] });
    // My own access may have changed (an admin editing themselves cannot, but keep it fresh).
    if (me?.id) void useSalesCrmAccess.getState().refresh(me.id);
  };

  const save = useMutation({
    mutationFn: () => {
      const input = crmFormToInput(form);
      if (!input) return salesCrmAccessApi.remove(userId, removeReason || form.reason, profile?.version ?? null);
      return salesCrmAccessApi.update(userId, { ...input, expectedVersion: profile ? profile.version : null });
    },
    onSuccess: async () => { toast.success('Sales CRM access saved'); setEditing(false); setRemoveReason(''); await refreshAll(); },
    onError: (err: any) => toast.error(err?.message || 'Could not save Sales CRM access'),
  });
  const remove = useMutation({
    mutationFn: () => salesCrmAccessApi.remove(userId, removeReason, profile?.version ?? null),
    onSuccess: async () => { toast.success('Sales CRM settings removed'); setRemoveReason(''); await refreshAll(); },
    onError: (err: any) => toast.error(err?.message || 'Could not remove Sales CRM settings'),
  });
  const resend = useMutation({
    mutationFn: () => salesCrmAccessApi.resendInvitation(userId),
    onSuccess: async (r: any) => { toast.success(r?.deliveryStatus === 'SENT' ? 'Invitation email sent' : 'Invitation created, but the email could not be sent'); await qc.invalidateQueries({ queryKey: ['sales-crm-access', 'invitation', userId] }); },
    onError: (err: any) => toast.error(err?.message || 'Could not resend the invitation'),
  });

  // Manager / Team Lead request
  const [reqForm, setReqForm] = useState<CrmFormValue>({ ...EMPTY_CRM_FORM, mode: 'GRANT' });
  const [reqOpen, setReqOpen] = useState(false);
  const submitRequest = useMutation({
    mutationFn: (removal: boolean) => {
      const input = crmFormToInput(reqForm);
      return salesCrmAccessApi.createRequest({ ...(input ?? { mode: 'GRANT' }), targetUserId: userId, removal, reason: reqForm.reason });
    },
    onSuccess: async () => { toast.success('Request sent to Admin for review'); setReqOpen(false); setReqForm({ ...EMPTY_CRM_FORM, mode: 'GRANT' }); await qc.invalidateQueries({ queryKey: ['sales-crm-access'] }); },
    onError: (err: any) => toast.error(err?.message || 'Could not send the request'),
  });
  const cancelRequest = useMutation({
    mutationFn: (id: string) => salesCrmAccessApi.cancelRequest(id),
    onSuccess: async () => { toast.success('Request cancelled'); await qc.invalidateQueries({ queryKey: ['sales-crm-access'] }); },
    onError: (err: any) => toast.error(err?.message || 'Could not cancel the request'),
  });

  const pending = useMemo(() => (requests.data ?? []).find((r: any) => r.status === 'PENDING'), [requests.data]);
  const myForTarget = useMemo(() => (myRequests.data ?? []).filter((r: any) => r.target?.id === userId).slice(0, 5), [myRequests.data, userId]);

  if (!isAdmin && !(canRequest && requestable.isSuccess)) return null;

  const isTargetAdmin = adminView.data?.entitlement?.accessSource === 'ROLE';
  const reasonOk = !crmNeedsReason(form) || form.reason.trim().length >= 3;
  const removalNeeded = !crmFormToInput(form) && !!profile && !profile.endedAt;

  return (
    <section aria-labelledby={`crm-panel-${userId}`} className="space-y-3">
      <div className="flex items-center gap-2">
        <ShieldCheck size={18} aria-hidden />
        <h3 id={`crm-panel-${userId}`} className="font-semibold" style={{ color: 'var(--text-primary)' }}>Sales CRM access</h3>
        {pending && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200 dark:bg-amber-400/15 dark:text-amber-200">Request pending</span>}
      </div>

      {isAdmin && (
        <>
          {adminView.isLoading && <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</p>}
          {adminView.isError && <p className="text-sm text-red-600">Could not load Sales CRM access.</p>}
          {adminView.data && <CrmEntitlementSummary e={adminView.data.entitlement} />}
          {adminView.data?.latestChange && (
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Last change: {AUDIT_LABEL[adminView.data.latestChange.action] ?? adminView.data.latestChange.action} on {fmt(adminView.data.latestChange.createdAt)}
            </p>
          )}
          {isTargetAdmin && <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Admins and Super Admins always have full Sales CRM access through their Apex role.</p>}

          {!isTargetAdmin && adminView.data && !editing && (
            <button type="button" className="apex-btn apex-btn-secondary py-1.5 text-sm" onClick={() => { setForm(profileToForm(profile)); setEditing(true); }}>Change Sales CRM access</button>
          )}
          {!isTargetAdmin && editing && (
            <div className="space-y-3 rounded-lg p-3" style={{ border: '1px solid var(--border-secondary)' }}>
              <CrmAccessEditor idPrefix={`edit-${userId}`} value={form} onChange={setForm} isAdmin />
              {removalNeeded && (
                <div>
                  <label className="apex-label" htmlFor={`crm-remove-reason-${userId}`}>Reason for removing the settings *</label>
                  <textarea id={`crm-remove-reason-${userId}`} rows={2} className="apex-input" value={removeReason} onChange={(e) => setRemoveReason(e.target.value)} />
                </div>
              )}
              <ExistingUserPreview userId={userId} value={form} />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="apex-btn apex-btn-primary py-1.5 text-sm disabled:opacity-50"
                  disabled={save.isPending || (removalNeeded ? removeReason.trim().length < 3 : !reasonOk) || (!crmFormToInput(form) && !removalNeeded)}
                  onClick={() => save.mutate()}
                >
                  {save.isPending ? 'Saving…' : 'Save Sales CRM access'}
                </button>
                <button type="button" className="apex-btn apex-btn-secondary py-1.5 text-sm" onClick={() => setEditing(false)}>Cancel</button>
              </div>
            </div>
          )}

          {!compact && profile && !profile.endedAt && !editing && (
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[200px]">
                <label className="apex-label" htmlFor={`crm-quick-remove-${userId}`}>Remove explicit settings (reason)</label>
                <input id={`crm-quick-remove-${userId}`} className="apex-input" value={removeReason} onChange={(e) => setRemoveReason(e.target.value)} placeholder="Reason" />
              </div>
              <button type="button" className="apex-btn py-1.5 text-sm text-white disabled:opacity-50" style={{ backgroundColor: 'var(--color-danger)' }} disabled={remove.isPending || removeReason.trim().length < 3} onClick={() => remove.mutate()}>
                <ShieldOff size={14} aria-hidden /> Remove
              </button>
            </div>
          )}

          {!compact && invitation.data?.setupRequired && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg p-3 text-sm" style={{ border: '1px solid var(--border-secondary)', color: 'var(--text-primary)' }}>
              <Mail size={16} aria-hidden />
              <span className="flex-1">
                Waiting for password setup.
                {invitation.data.invitation ? ` Link ${String(invitation.data.invitation.status).toLowerCase()}${invitation.data.invitation.expiresAt ? `, expires ${fmt(invitation.data.invitation.expiresAt)}` : ''}${invitation.data.invitation.deliveryStatus && invitation.data.invitation.deliveryStatus !== 'SENT' ? ' (email not delivered)' : ''}.` : ' No link has been sent.'}
              </span>
              <button type="button" className="apex-btn apex-btn-secondary py-1.5 text-sm" disabled={resend.isPending} onClick={() => resend.mutate()}>
                <Send size={14} aria-hidden /> {resend.isPending ? 'Sending…' : 'Resend invitation'}
              </button>
            </div>
          )}

          {!compact && (requests.data ?? []).length > 0 && (
            <div>
              <h4 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Requests</h4>
              <ul className="mt-1 space-y-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
                {(requests.data ?? []).slice(0, 5).map((r: any) => (
                  <li key={r.id}>{fmt(r.createdAt)} · {r.requester?.name ?? 'Unknown'} · {r.removal ? 'Remove settings' : r.requestedFunctionLabels || 'No functions'} · <strong>{String(r.status).toLowerCase()}</strong></li>
                ))}
              </ul>
            </div>
          )}

          {!compact && (audit.data ?? []).length > 0 && (
            <details>
              <summary className="cursor-pointer text-sm font-semibold" style={{ color: 'var(--text-primary)' }}><History size={14} className="inline" aria-hidden /> Sales CRM access history ({audit.data!.length})</summary>
              <ol className="mt-2 space-y-1.5 text-sm" style={{ color: 'var(--text-secondary)' }}>
                {audit.data!.map((a: any) => (
                  <li key={a.id}>
                    <span style={{ color: 'var(--text-primary)' }}>{AUDIT_LABEL[a.action] ?? a.action}</span>
                    {' · '}{fmt(a.createdAt)}{a.actorName ? ` · ${a.actorName}` : ''}{a.reason ? ` · “${a.reason}”` : ''}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </>
      )}

      {!isAdmin && canRequest && requestable.data && (
        <>
          <CrmEntitlementSummary e={requestable.data.entitlement} title="Current access" />
          {requestable.data.pendingRequest ? (
            <p className="flex items-center gap-1.5 text-sm" style={{ color: 'var(--text-secondary)' }}>
              <Clock size={14} aria-hidden /> A request for this person is waiting for Admin review{requestable.data.pendingRequest.mine ? ' (yours)' : ''}.
            </p>
          ) : !reqOpen ? (
            <button type="button" className="apex-btn apex-btn-secondary py-1.5 text-sm" onClick={() => setReqOpen(true)}>Request a Sales CRM access change</button>
          ) : (
            <div className="space-y-3 rounded-lg p-3" style={{ border: '1px solid var(--border-secondary)' }}>
              <CrmAccessEditor idPrefix={`req-${userId}`} value={reqForm} onChange={setReqForm} isAdmin={false} requestMode />
              <div className="flex flex-wrap gap-2">
                <button type="button" className="apex-btn apex-btn-primary py-1.5 text-sm disabled:opacity-50" disabled={submitRequest.isPending || reqForm.reason.trim().length < 3} onClick={() => submitRequest.mutate(false)}>Send request</button>
                <button type="button" className="apex-btn apex-btn-secondary py-1.5 text-sm disabled:opacity-50" disabled={submitRequest.isPending || reqForm.reason.trim().length < 3} onClick={() => submitRequest.mutate(true)}>Request removal of settings</button>
                <button type="button" className="apex-btn apex-btn-secondary py-1.5 text-sm" onClick={() => setReqOpen(false)}>Cancel</button>
              </div>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Only an Admin or Super Admin can approve. Action-level overrides are set by an Admin directly.</p>
            </div>
          )}
          {myForTarget.length > 0 && (
            <ul className="space-y-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              {myForTarget.map((r: any) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2">
                  <span>{fmt(r.createdAt)} · {r.removal ? 'Remove settings' : r.requestedFunctionLabels || 'No functions'} · <strong>{String(r.status).toLowerCase()}</strong>{r.decisionReason && r.status === 'REJECTED' ? ` · ${r.decisionReason}` : ''}</span>
                  {r.status === 'PENDING' && <button type="button" className="underline" disabled={cancelRequest.isPending} onClick={() => cancelRequest.mutate(r.id)}>Cancel</button>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function ExistingUserPreview({ userId, value }: { userId: string; value: CrmFormValue }) {
  const input = crmFormToInput(value);
  const key = JSON.stringify(input);
  const [debounced, setDebounced] = useState(key);
  useEffect(() => { const t = setTimeout(() => setDebounced(key), 350); return () => clearTimeout(t); }, [key]);
  const { data, error } = useQuery({
    queryKey: ['sales-crm-access', 'preview', userId, debounced],
    queryFn: () => salesCrmAccessApi.preview(userId, input, !input),
    enabled: debounced === key,
    retry: false,
  });
  if (error) return <p className="text-xs text-red-600">{(error as any)?.message ?? 'These settings are not valid.'}</p>;
  return <CrmEntitlementSummary e={data} title="After saving" />;
}
