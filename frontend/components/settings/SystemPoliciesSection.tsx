'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock3, GitCompareArrows, Save, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { settingsApi } from '@/lib/api';
import { LeaveAuthorityEditor } from './LeaveAuthorityEditor';
import { TicketClassificationDraftEditor, type ClassificationConfig } from './TicketClassificationDraftEditor';

type Revision = { version: number; title: string; summary: string; guidance: string; owner: string; content: { body?: string; config?: any }; effectiveFrom: string | null };
type Rule = { key: string; title: string; summary: string; currentConfig: any; leaveAuthorityEnabled?: boolean; published: Revision | null; scheduled: Revision | null; draft: Revision | null; history?: Revision[] };
type Administration = { system: Rule[]; canEditSystem: boolean };
type Form = { title: string; summary: string; guidance: string; owner: string; body: string; config: any };

function formFor(rule: Rule | null): Form {
  const revision = rule?.draft ?? rule?.published;
  return {
    title: revision?.title ?? rule?.title ?? '',
    summary: revision?.summary ?? rule?.summary ?? '',
    guidance: revision?.guidance ?? 'This rule controls the live Apex OS workflow.',
    owner: revision?.owner ?? 'Operations',
    body: revision?.content?.body ?? rule?.summary ?? '',
    config: structuredClone(rule?.draft?.content?.config ?? (rule?.key === 'system-ticket-types' ? rule?.currentConfig : rule?.published?.content?.config ?? rule?.currentConfig) ?? {}),
  };
}

function flat(value: any, prefix = ''): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { [prefix]: String(value ?? '—') };
  return Object.fromEntries(Object.entries(value).flatMap(([key, entry]) => Object.entries(flat(entry, prefix ? `${prefix}.${key}` : key))));
}

function NumberField({ label, value, onChange, min = 0, max = 720 }: { label: string; value: number; onChange: (value: number) => void; min?: number; max?: number }) {
  return <label className="block"><span className="apex-label">{label}</span><input type="number" min={min} max={max} value={value ?? 0} onChange={(event) => onChange(Number(event.target.value))} className="apex-input mt-1 w-full" /></label>;
}

function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="block"><span className="apex-label">{label}</span><input type="time" value={value ?? ''} onChange={(event) => onChange(event.target.value)} className="apex-input mt-1 w-full" /></label>;
}

function companyToday() {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function ClassificationPreview({ current, proposed }: { current: ClassificationConfig; proposed: ClassificationConfig }) {
  const oldTypes = new Map((current?.types ?? []).map((type) => [type.id, type]));
  const newIds = new Set(proposed.types.map((type) => type.id));
  const changes: string[] = [];
  for (const type of current?.types ?? []) if (!newIds.has(type.id)) changes.push(`Remove type: ${type.name}`);
  for (const type of proposed.types) {
    if (!type.id) { changes.push(`Add type: ${type.name}`); continue; }
    const before = oldTypes.get(type.id);
    if (!before) continue;
    if (before.name !== type.name) changes.push(`Rename type: ${before.name} → ${type.name}`);
    if (before.order !== type.order) changes.push(`Reorder type: ${type.name}`);
    const oldSubtypes = new Map(before.subtypes.map((subtype) => [subtype.id, subtype]));
    const newSubtypeIds = new Set(type.subtypes.map((subtype) => subtype.id));
    for (const subtype of before.subtypes) if (!newSubtypeIds.has(subtype.id)) changes.push(`Remove ${type.name} subtype: ${subtype.name}`);
    for (const subtype of type.subtypes) {
      if (!subtype.id) changes.push(`Add ${type.name} subtype: ${subtype.name}`);
      else {
        const old = oldSubtypes.get(subtype.id);
        if (old && old.name !== subtype.name) changes.push(`Rename ${type.name} subtype: ${old.name} → ${subtype.name}`);
        if (old && old.order !== subtype.order) changes.push(`Reorder ${type.name} subtype: ${subtype.name}`);
      }
    }
  }
  return <div className="mt-2 text-sm"><p>{changes.length} classification change{changes.length === 1 ? '' : 's'} across all departments.</p>
    {changes.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5">{changes.slice(0, 20).map((change, index) => <li key={`${index}-${change}`}>{change}</li>)}</ul>}
    {changes.length > 20 && <p className="mt-2 text-[var(--text-secondary)]">And {changes.length - 20} more changes.</p>}
    <p className="mt-2 text-[var(--text-secondary)]">Existing tickets keep their type IDs. Renaming a type can change the label shown for earlier tickets.</p>
  </div>;
}

export function SystemPoliciesSection() {
  const queryClient = useQueryClient();
  const [selectedKey, setSelectedKey] = useState('system-leave');
  const [edits, setEdits] = useState<Record<string, { baseline: string; form: Form }>>({});
  const [effectiveFrom, setEffectiveFrom] = useState(companyToday);
  const [showPreview, setShowPreview] = useState(false);
  const { data, isLoading, isError, refetch } = useQuery<Administration>({ queryKey: ['settings', 'policy-administration'], queryFn: settingsApi.getPolicyAdministration });
  const selected = data?.system?.find((rule) => rule.key === selectedKey) ?? null;
  const baseline = formFor(selected);
  const baselineKey = JSON.stringify(baseline);
  const edited = selected ? edits[selected.key] : null;
  const form = edited?.baseline === baselineKey ? edited.form : baseline;
  const hasUnsavedChanges = JSON.stringify(form) !== baselineKey;
  const setForm = (update: (current: Form) => Form) => {
    if (selected) { setEdits((current) => ({ ...current, [selected.key]: { baseline: baselineKey, form: update(form) } })); setShowPreview(false); }
  };
  const setConfig = (path: string[], value: unknown) => setForm((current) => {
    const config = structuredClone(current.config);
    let target = config;
    for (const key of path.slice(0, -1)) target = target[key];
    target[path[path.length - 1]] = value;
    return { ...current, config };
  });
  const changes = selected && selected.key !== 'system-ticket-types' ? Object.entries(flat(form.config)).filter(([path, value]) => flat(selected.currentConfig)[path] !== value) : [];

  const save = useMutation({
    mutationFn: async () => { const key = selected!.key; await settingsApi.savePolicyDraft(key, { domain: 'SYSTEM', title: form.title, summary: form.summary, guidance: form.guidance, owner: form.owner, content: { body: form.body, config: form.config } }); return key; },
    onSuccess: (key) => { toast.success('System rule draft saved'); queryClient.invalidateQueries({ queryKey: ['settings', 'policy-administration'] }); setEdits((current) => { const next = { ...current }; delete next[key]; return next; }); },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? error?.message ?? 'Could not save system rule'),
  });
  const publish = useMutation({
    mutationFn: () => settingsApi.publishPolicyDraft(selected!.key, selected!.key === 'system-ticket-types' ? companyToday() : effectiveFrom),
    onSuccess: () => { toast.success('System rule published'); setShowPreview(false); queryClient.invalidateQueries({ queryKey: ['settings', 'policy-administration'] }); queryClient.invalidateQueries({ queryKey: ['settings', 'system-overview'] }); },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? error?.message ?? 'Could not publish system rule'),
  });
  const discard = useMutation({
    mutationFn: () => settingsApi.discardCompanyDraft(selected!.key),
    onSuccess: () => { toast.success('Classification draft discarded'); setShowPreview(false); queryClient.invalidateQueries({ queryKey: ['settings', 'policy-administration'] }); },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? error?.message ?? 'Could not discard draft'),
  });

  if (isLoading) return <div className="apex-card p-8" aria-busy="true">Loading system policies…</div>;
  if (isError || !data) return <div className="apex-card p-8" role="alert">System policies are unavailable. <button type="button" onClick={() => refetch()} className="apex-btn apex-btn-secondary ml-3">Try again</button></div>;
  if (!data.canEditSystem) return <div className="apex-card p-8" role="alert">System policies require Super Admin access.</div>;

  return <section className="space-y-5">
    <header className="apex-card p-5 sm:p-6"><div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--accent)' }}><ShieldCheck size={17} />System policies · Super Admin</div><h2 className="mt-2 text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>Rules used by Apex OS</h2><p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>Edit rule values and explanations in a draft, then review and publish. Ticket classification publishes for today because ticket choices use live IDs.</p></header>
    <div className="grid gap-5 lg:grid-cols-[230px_minmax(0,1fr)]">
      <nav className="apex-card h-fit space-y-1 p-3" aria-label="System policy families">{data.system.map((rule) => <button type="button" key={rule.key} onClick={() => { setSelectedKey(rule.key); setShowPreview(false); }} className="w-full rounded-xl px-3 py-3 text-left text-sm" style={{ backgroundColor: selectedKey === rule.key ? 'var(--accent-subtle)' : 'transparent', color: selectedKey === rule.key ? 'var(--accent)' : 'var(--text-primary)' }}><span className="block font-semibold">{rule.title}</span><span className="mt-1 block text-xs" style={{ color: 'var(--text-secondary)' }}>{rule.leaveAuthorityEnabled ? 'Governed leave versions' : rule.draft ? `Draft v${rule.draft.version}` : rule.published ? `Current v${rule.published.version}` : 'Current configuration'}</span></button>)}</nav>
      {!selected ? <div className="apex-card p-8">Select a system policy.</div> : selected.key === 'system-leave' && selected.leaveAuthorityEnabled ? <LeaveAuthorityEditor /> : <div className="space-y-5">
        {selected.scheduled && <div className="flex items-center gap-2 rounded-xl border p-3 text-sm" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}><Clock3 size={16} />Version {selected.scheduled.version} is scheduled for {selected.scheduled.effectiveFrom?.slice(0, 10)}.</div>}
        {selected.key === 'system-leave' && selected.leaveAuthorityEnabled && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">Versioned leave authority is active. Legacy role quotas cannot be published here while it governs leave balances.</div>}
        <div className="apex-card space-y-5 p-5 sm:p-6">
          <div><h3 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>{selected.title}</h3><p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>{selected.summary}</p></div>
          <div className="grid gap-4 sm:grid-cols-2">{([['title', 'Title'], ['owner', 'Owner'], ['summary', 'Short summary'], ['guidance', 'Admin guidance']] as const).map(([key, label]) => <label key={key} className={key === 'summary' || key === 'guidance' ? 'sm:col-span-2' : ''}><span className="apex-label">{label}</span><input className="apex-input mt-1 w-full" value={form[key]} onChange={(event) => setForm((old) => ({ ...old, [key]: event.target.value }))} /></label>)}</div>
          <label className="block"><span className="apex-label">Rule explanation</span><textarea className="apex-input mt-1 w-full resize-y" rows={4} value={form.body} onChange={(event) => setForm((old) => ({ ...old, body: event.target.value }))} /></label>
        </div>
        {selected.key === 'system-ticket-types' && <TicketClassificationDraftEditor config={form.config as ClassificationConfig} onChange={(config) => setForm((old) => ({ ...old, config }))} />}
        <div className="apex-card space-y-4 p-5 sm:p-6"><h3 className="font-semibold" style={{ color: 'var(--text-primary)' }}>Rule values</h3>
          {selected.key === 'system-leave' && <div className="grid gap-4 sm:grid-cols-2">{['EMPLOYEE', 'TEAM_LEAD', 'MANAGER', 'INTERN'].map((role) => <NumberField key={role} label={`${role.replace('_', ' ')} paid days`} value={form.config.quotas?.[role]} onChange={(value) => setConfig(['quotas', role], value)} />)}<label><span className="apex-label">Legacy working week</span><select className="apex-input mt-1 w-full" value={form.config.workingDays} onChange={(event) => setConfig(['workingDays'], event.target.value)}>{['Mon–Fri', 'Mon–Sat', 'Mon–Sun'].map((days) => <option key={days} value={days}>{days}</option>)}</select></label></div>}
          {selected.key === 'system-work-schedule' && <div className="space-y-5"><div className="grid gap-4 sm:grid-cols-2"><label><span className="apex-label">Timezone</span><input className="apex-input mt-1 w-full" value={form.config.timezone ?? ''} onChange={(event) => setConfig(['timezone'], event.target.value)} /></label><NumberField label="Minimum workday · minutes" value={form.config.minimumWorkdayMinutes} onChange={(value) => setConfig(['minimumWorkdayMinutes'], value)} /></div><div className="grid gap-4 sm:grid-cols-2"><TimeField label="Employee start" value={form.config.employeeTiming?.start} onChange={(value) => setConfig(['employeeTiming', 'start'], value)} /><TimeField label="Employee end" value={form.config.employeeTiming?.end} onChange={(value) => setConfig(['employeeTiming', 'end'], value)} /><TimeField label="Team lead entry start" value={form.config.tlTiming?.entryStart} onChange={(value) => setConfig(['tlTiming', 'entryStart'], value)} /><TimeField label="Team lead entry end" value={form.config.tlTiming?.entryEnd} onChange={(value) => setConfig(['tlTiming', 'entryEnd'], value)} /><TimeField label="Team lead exit start" value={form.config.tlTiming?.exitStart} onChange={(value) => setConfig(['tlTiming', 'exitStart'], value)} /><TimeField label="Team lead exit end" value={form.config.tlTiming?.exitEnd} onChange={(value) => setConfig(['tlTiming', 'exitEnd'], value)} /><NumberField label="Team lead minimum · minutes" value={form.config.tlTiming?.minimumWorkdayMinutes} onChange={(value) => setConfig(['tlTiming', 'minimumWorkdayMinutes'], value)} /><TimeField label="Automatic close time" value={form.config.autoCloseTime} onChange={(value) => setConfig(['autoCloseTime'], value)} /></div><div className="flex flex-wrap gap-5">{[['employeeTiming', 'flexible', 'Flexible employee hours'], ['managerTiming', 'flexible', 'Flexible manager hours'], ['autoClose', '', 'Automatic close']] .map(([parent, key, label]) => <label key={label} className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-primary)' }}><input type="checkbox" checked={key ? Boolean(form.config[parent]?.[key]) : Boolean(form.config[parent])} onChange={(event) => setConfig(key ? [parent, key] : [parent], event.target.checked)} />{label}</label>)}</div></div>}
          {selected.key === 'system-service-levels' && <div className="overflow-x-auto"><table className="w-full min-w-[420px] text-left text-sm"><thead><tr><th className="py-2">Priority</th><th>Execution hours</th><th>Review hours</th></tr></thead><tbody>{['URGENT', 'HIGH', 'MEDIUM', 'LOW'].map((priority) => <tr key={priority} className="border-t" style={{ borderColor: 'var(--border-subtle)' }}><th className="py-2 font-medium">{priority}</th><td className="pr-3"><NumberField label={`${priority} execution`} value={form.config.execution?.[priority]} onChange={(value) => setConfig(['execution', priority], value)} /></td><td><NumberField label={`${priority} review`} value={form.config.review?.[priority]} onChange={(value) => setConfig(['review', priority], value)} /></td></tr>)}</tbody></table></div>}
          {selected.key === 'system-ticket-types' && <p className="text-sm text-[var(--text-secondary)]">The type and subtype list above is this rule's draft configuration. Changes to existing type scope are blocked to protect ticket history.</p>}
        </div>
          <div className="apex-card space-y-4 p-5 sm:p-6"><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold" style={{ color: 'var(--text-primary)' }}>Review and publish</h3><button type="button" onClick={() => save.mutate()} disabled={save.isPending || !hasUnsavedChanges || Boolean(selected.leaveAuthorityEnabled)} className="apex-btn apex-btn-secondary inline-flex min-h-11 items-center gap-2 disabled:opacity-50"><Save size={16} />{save.isPending ? 'Saving…' : 'Save draft'}</button></div><p className="text-sm" style={{ color: 'var(--text-secondary)' }}>{selected.key === 'system-ticket-types' ? 'Current ticket choices stay in effect while you prepare a draft. Existing tickets keep their type IDs when you publish.' : 'Current live values stay in effect while you prepare a draft. Publishing does not rewrite completed historical records.'}</p>{selected.draft && <>{selected.key === 'system-ticket-types' ? <p className="text-sm text-[var(--text-secondary)]">Effective today · ticket classification must be published immediately.</p> : <label className="block max-w-xs"><span className="apex-label">Effective date</span><input type="date" className="apex-input mt-1 w-full" value={effectiveFrom} onChange={(event) => { setEffectiveFrom(event.target.value); setShowPreview(false); }} /></label>}<button type="button" onClick={() => setShowPreview(true)} disabled={hasUnsavedChanges || Boolean(selected.leaveAuthorityEnabled)} className="apex-btn apex-btn-secondary inline-flex min-h-11 items-center gap-2 disabled:opacity-50"><GitCompareArrows size={16} />Preview changes</button></>}{showPreview && selected.draft && <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-subtle)' }}><p className="font-semibold" style={{ color: 'var(--text-primary)' }}>Changes on {selected.key === 'system-ticket-types' ? companyToday() : effectiveFrom}</p>{selected.key === 'system-ticket-types' ? <ClassificationPreview current={selected.currentConfig as ClassificationConfig} proposed={form.config as ClassificationConfig} /> : changes.length ? <ul className="mt-3 space-y-2 text-sm">{changes.map(([path, value]) => <li key={path}><strong>{path.replaceAll('.', ' › ')}</strong>: {flat(selected.currentConfig)[path] ?? '—'} → {value}</li>)}</ul> : <p className="mt-2 text-sm" style={{ color: 'var(--text-secondary)' }}>Rule values are unchanged; the explanation or metadata may still have changed.</p>}<button type="button" onClick={() => publish.mutate()} disabled={publish.isPending} className="apex-btn-primary mt-4 inline-flex min-h-11 items-center gap-2 px-5 disabled:opacity-50"><CheckCircle2 size={16} />{publish.isPending ? 'Publishing…' : 'Publish version'}</button></div>}</div>
        {selected.key === 'system-ticket-types' && selected.draft && <div className="apex-card flex flex-wrap items-center justify-between gap-3 p-5 text-sm"><p className="text-[var(--text-secondary)]">If live ticket types have changed since this draft began, discard it and start from the latest list.</p><button type="button" className="apex-btn apex-btn-secondary disabled:opacity-50" disabled={discard.isPending} onClick={() => { if (window.confirm('Discard this ticket classification draft?')) discard.mutate(); }}>{discard.isPending ? 'Discarding…' : 'Discard draft'}</button></div>}
        {!!selected.history?.length && <div className="apex-card p-5 sm:p-6"><h3 className="font-semibold" style={{ color: 'var(--text-primary)' }}>Published versions</h3><ul className="mt-3 space-y-2 text-sm">{selected.history.map((version) => <li key={version.version} className="flex flex-wrap justify-between gap-2 border-t border-[var(--border-subtle)] pt-2"><span>Version {version.version} · {version.title}</span><span style={{ color: 'var(--text-secondary)' }}>Effective {version.effectiveFrom?.slice(0, 10) ?? '—'}</span></li>)}</ul></div>}
      </div>}
    </div>
  </section>;
}
