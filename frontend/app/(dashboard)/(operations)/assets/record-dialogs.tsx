'use client';

import { FormEvent, ReactNode, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import toast from 'react-hot-toast';
import { AlertCircle, Check, Pencil, X } from 'lucide-react';
import { SearchableSelect } from '@apex/shared-ui/components/searchable-select';

/**
 * HR's tools for fixing assignment records (HR, admins and super admin):
 *   Resolve  for a row marked "Check with HR": record what really happened.
 *   Edit     correct an assignment's details, with a reason.
 * Both are kept in the Inventory audit trail, and a later workbook upload never undoes them.
 */

export type RecordRow = {
  id: string; employeeName: string; employeeId?: string | null; fromDate: string; toDate?: string | null; returned?: boolean;
  branch?: string | null; hodManagerName?: string | null; conditionAtIssue?: string | null; conditionAtReturn?: string | null; remarks?: string | null;
  asset?: { assetCode?: string; brandModel?: string | null; assetType?: { name?: string } | null; allocations?: Array<{ id: string; employeeName: string; fromDate: string; toDate: string | null; conditionAtReturn: string | null }> } | null;
};
type Person = { id: string; name: string; employeeCode: string | null; departmentName: string | null };
type Decision = 'STILL_HELD' | 'RETURNED' | 'REASSIGN' | 'VENDOR' | 'SCRAPPED';

const iso = (v?: string | null) => (v ? String(v).slice(0, 10) : '');
const todayIso = () => new Date().toISOString().slice(0, 10);
const shown = (v?: string | null) => (v ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(v)) : 'no date');
const problem = (remarks?: string | null) => (remarks ?? '').replace(/^Unclear record:\s*/i, '').replace(/\s*Check with HR\.?$/i, '') || 'The workbook doesn’t agree with itself about this asset.';
const errorText = (e: any) => e?.response?.data?.message ?? e?.message ?? 'Could not save. Try again.';

/**
 * The one Inventory pop-up style (canvas page 18, agreed 2026-11-26): title + subtitle, ×,
 * Cancel (outline) + one blue action. Esc closes it; a click outside does not (it holds fields).
 */
export function Shell({ title, subtitle, onClose, onSubmit, busy, submitLabel, children, footerStart, submitDisabled, busyLabel = 'Saving…', width = 600 }: { title: string; subtitle?: ReactNode; onClose: () => void; onSubmit: (e: FormEvent) => void; busy: boolean; submitLabel: string; children: ReactNode; footerStart?: ReactNode; submitDisabled?: boolean; busyLabel?: string; width?: number }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !document.querySelector('[role="alertdialog"]')) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(15,23,42,0.4)] sm:items-center sm:p-6">
    <div role="dialog" aria-modal="true" aria-labelledby="record-dialog-title" style={{ maxWidth: width }} className="apex-modal inventory-modal flex max-h-[100dvh] w-full flex-col overflow-hidden rounded-panel sm:max-h-[calc(100dvh-3rem)]">
      <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-6 py-4">
          <div><h2 id="record-dialog-title" className="text-base font-semibold text-[var(--text-primary)]">{title}</h2>{subtitle ? <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{subtitle}</p> : null}</div>
          <button type="button" aria-label="Close" onClick={onClose} className="apex-btn apex-btn-ghost apex-btn-icon rounded-control"><X size={16} /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">{children}</div>
        <div className="flex flex-col-reverse gap-2 border-t border-[var(--border-subtle)] px-6 py-4 sm:flex-row sm:items-center sm:justify-end">
          {footerStart && <div className="sm:mr-auto">{footerStart}</div>}
          <button type="button" onClick={onClose} className="apex-btn apex-btn-secondary rounded-control">Cancel</button>
          <button type="submit" disabled={busy || submitDisabled} className="apex-btn apex-btn-primary inline-flex items-center justify-center gap-2 rounded-control disabled:cursor-not-allowed disabled:opacity-50"><Check size={14} /> {busy ? busyLabel : submitLabel}</button>
        </div>
      </form>
    </div>
  </div>;
}

export function Field({ label, required, hint, children }: { label: string; required?: boolean; hint?: string; children: ReactNode }) {
  return <label className="grid gap-1.5"><span className="apex-label">{label}{required && <span className="text-[var(--danger-text)]"> *</span>}</span>{children}{hint && <span className="text-xs text-[var(--text-secondary)]">{hint}</span>}</label>;
}

/** Resolve a row marked "Check with HR". */
export function ResolveRecordDialog({ row, onClose, onDone }: { row: RecordRow; onClose: () => void; onDone: () => void }) {
  const code = row.asset?.assetCode ?? 'this asset';
  const name = row.employeeName;
  const [decision, setDecision] = useState<Decision | ''>('');
  const [date, setDate] = useState('');
  const [condition, setCondition] = useState('Good');
  const [needsRepair, setNeedsRepair] = useState(false);
  const [newHolderId, setNewHolderId] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const people = useQuery({ queryKey: ['asset-form-recipients'], queryFn: () => r<Person[]>(api.get('/asset-forms/recipients')), enabled: decision === 'REASSIGN', staleTime: 60_000 });
  const options: Array<[Decision, string, string]> = [
    ['STILL_HELD', `Still with ${name}`, 'They have it now. The red flag goes; nothing else changes.'],
    ['RETURNED', 'Returned', `${name} gave it back. Add the date and its condition.`],
    ['REASSIGN', 'With someone else', 'Another person has it. Pick them and the date they got it.'],
    ['VENDOR', 'Returned to the vendor', 'It has left the company.'],
    ['SCRAPPED', 'Returned and scrapped', `${name} gave it back damaged and it was thrown away.`],
  ];
  const save = useMutation({
    mutationFn: () => r<{ message: string }>(api.post(`/asset-registry/allocations/${row.id}/resolve`, { decision, date: date || undefined, condition: decision === 'RETURNED' ? condition : decision === 'SCRAPPED' ? (condition === 'Good' ? 'Damaged' : condition) : undefined, needsRepair: decision === 'RETURNED' ? needsRepair : undefined, newHolderId: decision === 'REASSIGN' ? newHolderId : undefined, note })),
    onSuccess: (out) => { toast.success(out?.message ?? 'Saved'); onDone(); },
    onError: (e) => setError(errorText(e)),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault(); setError('');
    if (!decision) return setError('Choose what really happened.');
    if (decision !== 'STILL_HELD' && !date) return setError('Add the date it happened.');
    if (decision === 'REASSIGN' && !newHolderId) return setError('Choose who has it now.');
    if (note.trim().length < 5) return setError('Add a short note: who confirmed it, and how.');
    save.mutate();
  };
  const history = row.asset?.allocations ?? [];

  return <Shell title={`Resolve ${code}`} subtitle={`${row.asset?.assetType?.name ?? 'Asset'}${row.asset?.brandModel ? ` · ${row.asset.brandModel}` : ''} · Apex shows it with ${name} since ${shown(row.fromDate)}`} onClose={onClose} onSubmit={submit} busy={save.isPending} submitLabel="Save decision">
    <div className="flex gap-3 rounded-control border border-[var(--danger-fill)] p-3 text-sm">
      <AlertCircle size={16} className="mt-0.5 shrink-0 text-[var(--danger-text)]" />
      <div><p className="font-semibold text-[var(--danger-text)]">What doesn’t match</p><p className="mt-0.5 text-[var(--text-secondary)]">{problem(row.remarks)}</p>
        <p className="mt-2 text-[var(--text-secondary)]">Ask {name} or check the asset in person, then record what you found.</p></div>
    </div>
    {history.length > 0 && <div className="text-sm"><p className="apex-label mb-1.5">Earlier holders of {code}</p>
      <ul className="divide-y divide-[var(--border-subtle)] rounded-control border border-[var(--border-primary)]">{history.map((h) => <li key={h.id} className="flex flex-wrap justify-between gap-2 px-3 py-2"><span className="text-[var(--text-primary)]">{h.employeeName}</span><span className="tabular-nums text-xs text-[var(--text-secondary)]">{shown(h.fromDate)} – {shown(h.toDate)}{h.conditionAtReturn ? ` · ${h.conditionAtReturn}` : ''}</span></li>)}</ul></div>}
    <fieldset><legend className="apex-label mb-2">What really happened? <span className="text-[var(--danger-text)]">*</span></legend>
      <div className="grid gap-2 sm:grid-cols-2">{options.map(([value, title, hint]) => (
        <label key={value} className={`flex cursor-pointer gap-3 rounded-control border p-3 ${decision === value ? 'border-[var(--accent)] bg-[var(--accent-subtle)]' : 'border-[var(--border-primary)]'}`}>
          <input type="radio" name="decision" value={value} checked={decision === value} onChange={() => setDecision(value)} className="mt-0.5 h-4 w-4 shrink-0 self-start accent-[var(--accent)]" />
          <span><span className="block text-sm font-medium text-[var(--text-primary)]">{title}</span><span className="block text-xs text-[var(--text-secondary)]">{hint}</span></span>
        </label>))}</div>
    </fieldset>
    {decision && decision !== 'STILL_HELD' && <div className="grid gap-4 sm:grid-cols-2">
      <Field label={decision === 'REASSIGN' ? 'Date they got it' : decision === 'VENDOR' ? 'Date it went back' : 'Return date'} required>
        <input type="date" value={date} min={iso(row.fromDate)} max={todayIso()} onChange={(e) => setDate(e.target.value)} className="apex-input h-9 rounded-control px-3 text-sm" />
      </Field>
      {(decision === 'RETURNED' || decision === 'SCRAPPED') && <Field label="Condition">
        <select value={decision === 'SCRAPPED' && condition === 'Good' ? 'Damaged' : condition} onChange={(e) => setCondition(e.target.value)} className="apex-input h-9 rounded-control px-3 text-sm">{decision !== 'SCRAPPED' && <option>Good</option>}<option>Bad</option><option>Damaged</option></select>
      </Field>}
      {decision === 'RETURNED' && <label className="flex items-center gap-2 text-sm text-[var(--text-primary)] sm:col-span-2"><input type="checkbox" checked={needsRepair} onChange={(e) => setNeedsRepair(e.target.checked)} className="accent-[var(--accent)]" /> Needs repair (adds it to Repairs)</label>}
      {/* Not inside a wrapping <label>: a click on a list row would re-open the list. */}
      {decision === 'REASSIGN' && <div className="grid gap-1.5">
        <label htmlFor="resolve-new-holder" className="apex-label">Who has it now<span className="text-[var(--danger-text)]"> *</span></label>
        <SearchableSelect id="resolve-new-holder" value={newHolderId} onChange={(e) => setNewHolderId(e.target.value)} triggerClassName="apex-input h-9 rounded-control px-3 text-sm" disabled={people.isLoading}>
          <option value="">{people.isLoading ? 'Loading…' : 'Choose a person'}</option>
          {(people.data ?? []).filter((p) => p.id !== row.employeeId).map((p) => <option key={p.id} value={p.id}>{p.name}{p.departmentName ? ` · ${p.departmentName}` : ''}</option>)}
        </SearchableSelect>
      </div>}
    </div>}
    <Field label="Note" required hint="Saved with the record, so anyone can see why it changed.">
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} placeholder="Confirmed with Ravi Testname on 18 Nov; laptop is at his desk" className="apex-input rounded-control px-3 py-2 text-sm" />
    </Field>
    {error && <p role="alert" className="flex items-start gap-2 text-sm text-[var(--danger-text)]"><AlertCircle size={16} className="mt-0.5 shrink-0" />{error}</p>}
  </Shell>;
}

/**
 * Set who holds an open assignment (owner, 14 Dec 2026), for a holder Apex could not confirm.
 * Links the assignment to the person, so it shows in their My assets. The assignment itself
 * (dates, the name on the sheet) does not change; the reason goes to the audit trail.
 */
export function SetHolderDialog({ allocationId, code, sheetName, suggestedId, onClose, onDone }: {
  allocationId: string; code: string; sheetName: string | null; suggestedId?: string | null; onClose: () => void; onDone: (message: string) => void;
}) {
  const [userId, setUserId] = useState(suggestedId ?? '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const people = useQuery({ queryKey: ['asset-form-recipients'], queryFn: () => r<Person[]>(api.get('/asset-forms/recipients')), staleTime: 60_000 });
  const save = useMutation({
    mutationFn: () => r<{ message: string }>(api.post(`/asset-registry/allocations/${allocationId}/holder`, { userId, reason })),
    onSuccess: (out) => onDone(out?.message ?? 'Holder set'),
    onError: (e) => setError(errorText(e)),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault(); setError('');
    if (!userId) return setError('Choose who holds it.');
    if (reason.trim().length < 5) return setError('Add the reason: who confirmed it, and how.');
    save.mutate();
  };
  return <Shell title={`Set holder for ${code}`} subtitle={sheetName ? `The sheet says “${sheetName}”. Pick the person in Apex who has it.` : 'Pick the person in Apex who has it.'} onClose={onClose} onSubmit={submit} busy={save.isPending} submitLabel="Set holder">
    {/* Not inside a wrapping <label>: a click on a list row would re-open the list. */}
    <div className="grid gap-1.5">
      <label htmlFor="set-holder-person" className="apex-label">Who has it<span className="text-[var(--danger-text)]"> *</span></label>
      <SearchableSelect id="set-holder-person" value={userId} onChange={(e) => setUserId(e.target.value)} triggerClassName="apex-input h-9 rounded-control px-3 text-sm" disabled={people.isLoading}>
        <option value="">{people.isLoading ? 'Loading…' : 'Choose a person'}</option>
        {(people.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}{p.departmentName ? ` · ${p.departmentName}` : ''}</option>)}
      </SearchableSelect>
    </div>
    <Field label="Reason" required hint="Saved in the audit trail, so anyone can see who confirmed it.">
      <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300} placeholder="Checked with the team lead; the laptop is at their desk" className="apex-input rounded-control px-3 py-2 text-sm" />
    </Field>
    {error && <p role="alert" className="flex items-start gap-2 text-sm text-[var(--danger-text)]"><AlertCircle size={16} className="mt-0.5 shrink-0" />{error}</p>}
  </Shell>;
}

/** Correct an assignment's details. Who holds it, and returning it, go through Return or Resolve. */
export function EditRecordDialog({ row, onClose, onDone }: { row: RecordRow; onClose: () => void; onDone: () => void }) {
  const start = useMemo(() => ({
    fromDate: iso(row.fromDate), toDate: iso(row.toDate), conditionAtIssue: row.conditionAtIssue ?? '', conditionAtReturn: row.conditionAtReturn ?? '',
    branch: row.branch ?? '', hodManagerName: row.hodManagerName ?? '', remarks: row.remarks ?? '',
  }), [row]);
  const [form, setForm] = useState(start);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const set = (k: keyof typeof start) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const changed = (Object.keys(start) as Array<keyof typeof start>).filter((k) => form[k] !== start[k]);
  const save = useMutation({
    mutationFn: () => r<{ message: string }>(api.patch(`/asset-registry/allocations/${row.id}`, { ...Object.fromEntries(changed.map((k) => [k, form[k] || null])), reason })),
    onSuccess: (out) => { toast.success(out?.message ?? 'Saved'); onDone(); },
    onError: (e) => setError(errorText(e)),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault(); setError('');
    if (!changed.length) return setError('Change something first.');
    if (reason.trim().length < 5) return setError('Add the reason for the change.');
    save.mutate();
  };
  const input = 'apex-input h-9 rounded-control px-3 text-sm';
  return <Shell title={`Edit ${row.asset?.assetCode ?? 'assignment'}`} subtitle={<span className="inline-flex items-center gap-1.5"><Pencil size={12} /> {row.employeeName} · {row.returned ? `returned ${shown(row.toDate)}` : 'still has it'}</span>} onClose={onClose} onSubmit={submit} busy={save.isPending} submitLabel="Save changes">
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Start date" required><input type="date" value={form.fromDate} max={todayIso()} onChange={set('fromDate')} className={input} /></Field>
      <Field label="Return date" hint={row.returned ? undefined : 'Use Return or Resolve to close it.'}><input type="date" value={form.toDate} min={form.fromDate} max={todayIso()} onChange={set('toDate')} disabled={!row.returned} className={input} /></Field>
      <Field label="Condition at issue"><input value={form.conditionAtIssue} onChange={set('conditionAtIssue')} maxLength={120} className={input} /></Field>
      <Field label="Condition at return"><input value={form.conditionAtReturn} onChange={set('conditionAtReturn')} maxLength={120} disabled={!row.returned} className={input} /></Field>
      <Field label="Branch"><input value={form.branch} onChange={set('branch')} maxLength={120} className={input} /></Field>
      <Field label="HOD / Manager"><input value={form.hodManagerName} onChange={set('hodManagerName')} maxLength={120} className={input} /></Field>
    </div>
    <Field label="Remarks"><textarea value={form.remarks} onChange={set('remarks')} rows={2} maxLength={500} className="apex-input rounded-control px-3 py-2 text-sm" /></Field>
    <Field label="Reason for the change" required hint="Saved in the Inventory audit trail.">
      <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="The sheet had the wrong start date" className={input} />
    </Field>
    {error && <p role="alert" className="flex items-start gap-2 text-sm text-[var(--danger-text)]"><AlertCircle size={16} className="mt-0.5 shrink-0" />{error}</p>}
  </Shell>;
}
