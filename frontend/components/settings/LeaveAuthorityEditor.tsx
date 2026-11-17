'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@apex/core-identity';
import toast from 'react-hot-toast';
import { settingsApi } from '@/lib/api';

type LeaveVersion = {
  id: string; policyKey: string; version: number; status: string; name: string; financialYear: string;
  effectiveFrom: string; totalPaidLeaves: number; standardLeaveMinimumNoticeDays: number;
  compOffExpiryDays: number; createdById: string | null;
  lwpAfterBalanceExhausted: boolean; approvedLeavePriorityOverAbsent: boolean;
  weeklyOffExcluded: boolean; holidaysExcluded: boolean;
  firstHalfInEarliest: string; firstHalfInLatest: string; firstHalfRequiredPresenceMinutes: number;
  secondHalfInEarliest: string; secondHalfInLatest: string; secondHalfOutTime: string;
};
type Values = Pick<LeaveVersion,
  'name' | 'totalPaidLeaves' | 'standardLeaveMinimumNoticeDays' | 'compOffExpiryDays' |
  'lwpAfterBalanceExhausted' | 'approvedLeavePriorityOverAbsent' | 'weeklyOffExcluded' | 'holidaysExcluded' |
  'firstHalfInEarliest' | 'firstHalfInLatest' | 'firstHalfRequiredPresenceMinutes' |
  'secondHalfInEarliest' | 'secondHalfInLatest' | 'secondHalfOutTime'>;
const numberFields = [
  ['totalPaidLeaves', 'Annual paid days', 365],
  ['standardLeaveMinimumNoticeDays', 'Minimum planned-leave notice · days', 90],
  ['compOffExpiryDays', 'Comp Off expiry · days', 365],
  ['firstHalfRequiredPresenceMinutes', 'First-half required presence · minutes', 720],
] as const;
const timeFields = [
  ['firstHalfInEarliest', 'First-half entry start'], ['firstHalfInLatest', 'First-half entry end'],
  ['secondHalfInEarliest', 'Second-half entry start'], ['secondHalfInLatest', 'Second-half entry end'],
  ['secondHalfOutTime', 'Second-half exit'],
] as const;
const switchFields = [
  ['lwpAfterBalanceExhausted', 'Unpaid leave after paid balance is exhausted'],
  ['approvedLeavePriorityOverAbsent', 'Approved leave takes priority over absence'],
  ['weeklyOffExcluded', 'Exclude weekly offs from leave days'],
  ['holidaysExcluded', 'Exclude holidays from leave days'],
] as const;
function valuesFor(row: LeaveVersion): Values {
  return Object.fromEntries([
    'name', ...numberFields.map(([key]) => key), ...timeFields.map(([key]) => key),
    ...switchFields.map(([key]) => key),
  ].map((key) => [key, row[key as keyof LeaveVersion]])) as Values;
}

export function LeaveAuthorityEditor() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [seriesKey, setSeriesKey] = useState<string | null>(null);
  const [edited, setEdited] = useState<{ baseline: string; values: Values; effectiveFrom: string } | null>(null);
  const query = useQuery<{ versions: LeaveVersion[] }>({ queryKey: ['settings', 'leave-authority'], queryFn: settingsApi.getLeaveAuthorityAdministration });
  const versions = query.data?.versions ?? [];
  const keys = [...new Set(versions.map((row) => row.policyKey))];
  const selectedKey = seriesKey && keys.includes(seriesKey) ? seriesKey : keys[0];
  const series = versions.filter((row) => row.policyKey === selectedKey).sort((a, b) => b.version - a.version);
  const draft = series.find((row) => row.status === 'DRAFT');
  const approved = series.find((row) => row.status === 'APPROVED');
  const current = series.find((row) => row.status === 'ACTIVE') ?? series.find((row) => row.status === 'SCHEDULED');
  const source = draft ?? approved ?? current;
  const baseline = source ? { values: valuesFor(source), effectiveFrom: source.status === 'DRAFT' ? source.effectiveFrom.slice(0, 10) : new Date().toLocaleDateString('en-CA') } : null;
  const baselineKey = JSON.stringify(baseline);
  const form = edited?.baseline === baselineKey ? edited : baseline;
  const dirty = JSON.stringify(form && { values: form.values, effectiveFrom: form.effectiveFrom }) !== baselineKey;
  const refresh = () => { queryClient.invalidateQueries({ queryKey: ['settings', 'leave-authority'] }); queryClient.invalidateQueries({ queryKey: ['settings', 'policy-administration'] }); queryClient.invalidateQueries({ queryKey: ['settings', 'system-overview'] }); };
  const change = (update: (value: { values: Values; effectiveFrom: string }) => { values: Values; effectiveFrom: string }) => {
    if (form) setEdited({ ...update(form), baseline: baselineKey });
  };
  const save = useMutation({
    mutationFn: () => draft
      ? settingsApi.updateLeaveAuthorityDraft(draft.id, form)
      : settingsApi.createLeaveAuthorityDraft(current!.id, form),
    onSuccess: () => { toast.success(draft ? 'Leave draft saved' : 'Leave draft created'); setEdited(null); refresh(); },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? error?.message ?? 'Could not save leave draft'),
  });
  const approve = useMutation({
    mutationFn: () => settingsApi.approveLeaveAuthorityDraft(draft!.id),
    onSuccess: () => { toast.success('Leave version approved'); refresh(); },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? error?.message ?? 'Could not approve leave version'),
  });
  const activate = useMutation({
    mutationFn: () => settingsApi.activateLeaveAuthorityDraft(approved!.id),
    onSuccess: () => { toast.success('Leave version activated or scheduled'); refresh(); },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? error?.message ?? 'Could not activate leave version'),
  });

  if (query.isLoading) return <div className="apex-card p-6" aria-busy="true">Loading governed leave policies…</div>;
  if (query.isError) return <div className="apex-card p-6" role="alert">Leave policy versions are unavailable. <button type="button" onClick={() => query.refetch()} className="apex-btn apex-btn-secondary ml-2">Try again</button></div>;
  if (!source) return <div className="apex-card p-6" role="status">No governed leave policy exists. Set up a baseline leave policy before editing its next version.</div>;

  return <div className="space-y-5">
    <div className="apex-card p-5 sm:p-6"><h3 className="font-semibold text-[var(--text-primary)]">Versioned leave authority</h3><p className="mt-1 text-sm text-[var(--text-secondary)]">New paid requests use one annual balance. Historical Casual and Sick allocations remain in old records, not new entitlements. A new version needs approval and activation by a second Super Admin.</p></div>
    {keys.length > 1 && <nav className="flex flex-wrap gap-2" aria-label="Leave policy series">{keys.map((key) => <button key={key} type="button" onClick={() => { if (dirty && !window.confirm('Discard unsaved leave changes?')) return; setSeriesKey(key); setEdited(null); }} className="apex-btn apex-btn-secondary">{versions.find((row) => row.policyKey === key)?.name ?? key}</button>)}</nav>}
    <div className="apex-card space-y-5 p-5 sm:p-6">
      <div><h3 className="font-semibold text-[var(--text-primary)]">{source.name} · v{source.version}</h3><p className="text-sm text-[var(--text-secondary)]">{source.financialYear} · {source.status} · effective {source.effectiveFrom.slice(0, 10)}</p></div>
      {approved ? <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Version {approved.version} is approved. Another Super Admin must activate it.</p> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="sm:col-span-2"><span className="apex-label">Policy name</span><input className="apex-input mt-1 w-full" value={form?.values.name ?? ''} disabled={Boolean(approved)} onChange={(event) => change((old) => ({ ...old, values: { ...old.values, name: event.target.value } }))} /></label>
        {numberFields.map(([key, label, max]) => <label key={key}><span className="apex-label">{label}</span><input type="number" min={key === 'compOffExpiryDays' || key === 'firstHalfRequiredPresenceMinutes' ? 1 : 0} max={max} className="apex-input mt-1 w-full" value={form?.values[key] ?? 0} disabled={Boolean(approved)} onChange={(event) => change((old) => ({ ...old, values: { ...old.values, [key]: Number(event.target.value) } }))} /></label>)}
        <h4 className="sm:col-span-2 font-medium text-[var(--text-primary)]">Half-day attendance windows</h4>
        {timeFields.map(([key, label]) => <label key={key}><span className="apex-label">{label}</span><input type="time" className="apex-input mt-1 w-full" value={form?.values[key] ?? ''} disabled={Boolean(approved)} onChange={(event) => change((old) => ({ ...old, values: { ...old.values, [key]: event.target.value } }))} /></label>)}
        <h4 className="sm:col-span-2 font-medium text-[var(--text-primary)]">Day counting and absence</h4>
        {switchFields.map(([key, label]) => <label key={key} className="flex items-center gap-3 rounded-lg border border-[var(--border-subtle)] p-3 text-sm"><input type="checkbox" checked={form?.values[key] ?? false} disabled={Boolean(approved)} onChange={(event) => change((old) => ({ ...old, values: { ...old.values, [key]: event.target.checked } }))} /><span>{label}</span></label>)}
        <label><span className="apex-label">Effective date</span><input type="date" className="apex-input mt-1 w-full" value={form?.effectiveFrom ?? ''} disabled={Boolean(approved)} onChange={(event) => change((old) => ({ ...old, effectiveFrom: event.target.value }))} /></label>
      </div>
      <div className="flex flex-wrap gap-3 border-t border-[var(--border-subtle)] pt-4">{!approved && <button type="button" onClick={() => save.mutate()} disabled={save.isPending || !form || (!draft && !current) || (Boolean(draft) && !dirty)} className="apex-btn-primary min-h-11 px-5 disabled:opacity-50">{save.isPending ? 'Saving…' : draft ? 'Save draft' : 'Create next version'}</button>}{draft && <button type="button" onClick={() => approve.mutate()} disabled={approve.isPending || dirty} className="apex-btn apex-btn-secondary min-h-11 disabled:opacity-50">{approve.isPending ? 'Approving…' : 'Approve draft'}</button>}{approved && <button type="button" onClick={() => activate.mutate()} disabled={activate.isPending || approved.createdById === user?.id} className="apex-btn-primary min-h-11 px-5 disabled:opacity-50">{activate.isPending ? 'Activating…' : 'Activate version'}</button>}</div>
      {approved?.createdById === user?.id && <p className="text-sm text-[var(--text-secondary)]">You created this version. A different Super Admin must activate it.</p>}
    </div>
    <div className="apex-card p-5 sm:p-6"><h3 className="font-semibold text-[var(--text-primary)]">Version history</h3><ul className="mt-3 space-y-2 text-sm">{series.map((row) => <li key={row.id} className="flex flex-wrap justify-between gap-2 border-t border-[var(--border-subtle)] pt-2"><span>v{row.version} · {row.name} · {row.status}</span><span className="text-[var(--text-secondary)]">{row.effectiveFrom.slice(0, 10)}</span></li>)}</ul></div>
  </div>;
}
