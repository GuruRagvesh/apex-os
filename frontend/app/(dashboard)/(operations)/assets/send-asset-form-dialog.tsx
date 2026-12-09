'use client';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import toast from 'react-hot-toast';
import { AlertCircle, Send, X } from 'lucide-react';
import { SearchableSelect } from '@apex/shared-ui/components/searchable-select';
import { AssetForm, AssetFormPurpose, AssetFormScope } from './asset-form-shared';

type Recipient = { id: string; name: string; employeeCode: string | null; email: string; designation: string | null; departmentId: string | null; departmentName: string | null };

const NO_DEPARTMENT = '__none__';

/**
 * HR / admin pop-up: choose the form (assign or handover, single or multiple)
 * and the person. The employee fills in everything else on the form itself.
 */
/** Opened from an accepted asset ticket: the person is fixed, only the fitting purposes show, and the form is linked to the ticket. */
export type SendFormPreset = { recipientId: string; recipientName: string; purposes: AssetFormPurpose[]; scope: AssetFormScope; assetRequestId?: string };

/**
 * Opened with people already chosen (HR Assets: joiners who need kit, people with returns due):
 * only the fitting purposes show, the people are listed ticked, and HR can untick any.
 * One person sends one form; several send one form each under a batch code.
 */
export type SendFormPrefill = { purposes: AssetFormPurpose[]; people: Array<{ id: string; name: string }>; note?: string };

export function SendAssetFormDialog({ onClose, onSent, preset, prefill }: { onClose: () => void; onSent: (form: AssetForm) => void; preset?: SendFormPreset; prefill?: SendFormPrefill }) {
  const [purpose, setPurpose] = useState<AssetFormPurpose>(preset?.purposes[0] ?? prefill?.purposes[0] ?? 'ASSIGN');
  const [scope, setScope] = useState<AssetFormScope>(preset?.scope ?? (prefill ? 'MULTIPLE' : 'SINGLE'));
  const [departmentId, setDepartmentId] = useState('');
  const [recipientId, setRecipientId] = useState(preset?.recipientId ?? '');
  // Several people at once (forms builder): one form each, sharing a batch code.
  const [several, setSeveral] = useState(!!prefill && prefill.people.length > 1);
  const [chosen, setChosen] = useState<string[]>(() => prefill?.people.map((person) => person.id) ?? []);
  const [error, setError] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    dialogRef.current?.querySelector<HTMLElement>('input, select, button')?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const recipientsQuery = useQuery({ queryKey: ['asset-form-recipients'], queryFn: () => r<Recipient[]>(api.get('/asset-forms/recipients')), staleTime: 5 * 60_000, enabled: !preset && !prefill });
  const recipients = useMemo(() => recipientsQuery.data ?? [], [recipientsQuery.data]);
  const departments = useMemo(() => {
    const map = new Map<string, string>();
    for (const person of recipients) map.set(person.departmentId ?? NO_DEPARTMENT, person.departmentName ?? 'No department');
    return [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [recipients]);
  const people = recipients.filter((person) => departmentId && (person.departmentId ?? NO_DEPARTMENT) === departmentId);
  const recipient = recipients.find((person) => person.id === recipientId);

  const send = useMutation({
    mutationFn: () => r<AssetForm>(api.post('/asset-forms', { purpose, scope, recipientId: prefill ? chosen[0] : recipientId, ...(preset?.assetRequestId && { assetRequestId: preset.assetRequestId }) })),
    onSuccess: (form) => {
      toast.success(form.emailSentAt
        ? `Form ${form.formCode} sent to ${form.recipientName}'s email and Apex notifications`
        : `Form ${form.formCode} is in ${form.recipientName}'s Apex notifications. The email could not be sent; you can resend it from the form.`);
      onSent(form);
    },
    onError: (failure: any) => setError(failure?.response?.data?.message ?? 'The form could not be sent. Try again.'),
  });
  const sendBatch = useMutation({
    mutationFn: () => r<{ batchId: string; forms: AssetForm[] }>(api.post('/asset-forms', { purpose, scope, recipientIds: chosen })),
    onSuccess: (result) => {
      const notEmailed = result.forms.filter((form) => !form.emailSentAt).length;
      toast.success(`${result.forms.length} forms sent as batch ${result.batchId}.${notEmailed ? ` ${notEmailed} could not be emailed; they are in Apex notifications.` : ''}`);
      if (result.forms[0]) onSent(result.forms[0]);
    },
    onError: (failure: any) => setError(failure?.response?.data?.message ?? 'The forms could not be sent. Try again.'),
  });
  const pending = send.isPending || sendBatch.isPending;
  const toggle = (id: string) => setChosen((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));
  const allShown = people.length > 0 && people.every((person) => chosen.includes(person.id));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (prefill) {
      if (!chosen.length) return setError('Tick at least one person.');
      setError('');
      return chosen.length > 1 ? sendBatch.mutate() : send.mutate();
    }
    if (several) {
      if (!chosen.length) return setError('Choose the employees to send the form to.');
      setError('');
      return sendBatch.mutate();
    }
    if (!recipientId) return setError('Choose the department and the employee.');
    setError('');
    send.mutate();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(15,23,42,0.4)] sm:items-center sm:p-6">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="send-asset-form-title" className="apex-modal flex max-h-[100dvh] w-full max-w-[560px] flex-col overflow-hidden rounded-panel sm:max-h-[calc(100dvh-3rem)]">
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-6 py-4">
            <div>
              <h2 id="send-asset-form-title" className="text-base font-semibold text-[var(--text-primary)]">Send asset form</h2>            </div>
            <button type="button" aria-label="Close" onClick={onClose} className="apex-btn apex-btn-ghost apex-btn-icon rounded-control"><X size={16} /></button>
          </div>

          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">
            <fieldset>
              <legend className="apex-label mb-2">Form purpose</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {([['ASSIGN', 'Assign assets', 'The employee records the assets they received.'], ['HANDOVER', 'Handover', 'The employee records the assets they give back.']] as const).filter(([value]) => (!preset || preset.purposes.includes(value)) && (!prefill || prefill.purposes.includes(value))).map(([value, title, hint]) => (
                  <label key={value} className={`flex cursor-pointer gap-3 rounded-control border p-3 ${purpose === value ? 'border-[var(--accent)] bg-[var(--accent-subtle)]' : 'border-[var(--border-primary)]'}`}>
                    <input type="radio" name="purpose" value={value} checked={purpose === value} onChange={() => setPurpose(value)} className="mt-0.5 h-4 w-4 shrink-0 self-start accent-[var(--accent)]" />
                    <span><span className="block text-sm font-medium text-[var(--text-primary)]">{title}</span><span className="block text-xs text-[var(--text-secondary)]">{hint}</span></span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset>
              <legend className="apex-label mb-2">Form type</legend>
              <div className="inline-flex rounded-control border border-[var(--border-primary)] p-0.5" role="radiogroup">
                {([['SINGLE', 'Single asset'], ['MULTIPLE', 'Multiple assets']] as const).map(([value, title]) => (
                  <button key={value} type="button" role="radio" aria-checked={scope === value} onClick={() => setScope(value)}
                    className={`min-h-8 rounded-control px-3 text-sm font-medium ${scope === value ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
                    {title}
                  </button>
                ))}
              </div>
            </fieldset>

            {!preset && !prefill && (
              <fieldset>
                <legend className="apex-label mb-2">Send to</legend>
                <div className="inline-flex rounded-control border border-[var(--border-primary)] p-0.5" role="radiogroup">
                  {([[false, 'One person'], [true, 'Several people']] as const).map(([value, title]) => (
                    <button key={title} type="button" role="radio" aria-checked={several === value} onClick={() => { setSeveral(value); setError(''); }}
                      className={`min-h-8 rounded-control px-3 text-sm font-medium ${several === value ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
                      {title}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}

            {preset ? (
              <p className="text-sm text-[var(--text-secondary)]">To <span className="font-medium text-[var(--text-primary)]">{preset.recipientName}</span></p>
            ) : prefill ? (
              <fieldset className="rounded-control border border-[var(--border-primary)]">
                <legend className="apex-label px-1">Send to</legend>
                {prefill.note && <p className="px-3 pt-1 text-xs text-[var(--text-secondary)]">{prefill.note}</p>}
                <ul className="max-h-56 overflow-y-auto">
                  {prefill.people.map((person) => (
                    <li key={person.id}>
                      <label className="flex items-center gap-2 px-3 py-1.5 text-sm text-[var(--text-primary)]">
                        <input type="checkbox" checked={chosen.includes(person.id)} onChange={() => toggle(person.id)} className="h-4 w-4 accent-[var(--accent)]" />
                        <span className="min-w-0 truncate">{person.name}</span>
                      </label>
                    </li>
                  ))}
                </ul>
                <p className="px-3 pb-2 text-xs text-[var(--text-secondary)]">{chosen.length > 1 ? `${chosen.length} chosen. Each gets their own form; all share one batch code.` : chosen.length ? '1 chosen.' : 'Nobody ticked.'}</p>
              </fieldset>
            ) : several ? (
            <div className="grid gap-3">
              <label className="grid gap-1.5 sm:max-w-xs">
                <span className="apex-label">Department <span className="text-[var(--danger-text)]">*</span></span>
                <select value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} className="apex-input h-9 rounded-control px-3 text-sm" disabled={recipientsQuery.isLoading}>
                  <option value="">{recipientsQuery.isLoading ? 'Loading…' : 'Choose a department'}</option>
                  {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
                </select>
              </label>
              {departmentId && (
                <fieldset className="rounded-control border border-[var(--border-primary)]">
                  <legend className="sr-only">Employees</legend>
                  <label className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-2 text-sm font-medium text-[var(--text-primary)]">
                    <input type="checkbox" checked={allShown} onChange={() => setChosen((current) => allShown
                      ? current.filter((id) => !people.some((person) => person.id === id))
                      : [...new Set([...current, ...people.map((person) => person.id)])])} className="h-4 w-4 accent-[var(--accent)]" />
                    Select all shown ({people.length})
                  </label>
                  <ul className="max-h-56 overflow-y-auto">
                    {people.map((person) => (
                      <li key={person.id}>
                        <label className="flex items-center gap-2 px-3 py-1.5 text-sm text-[var(--text-primary)]">
                          <input type="checkbox" checked={chosen.includes(person.id)} onChange={() => toggle(person.id)} className="h-4 w-4 accent-[var(--accent)]" />
                          <span className="min-w-0 truncate">{person.name}{person.employeeCode ? <span className="text-[var(--text-tertiary)]"> · {person.employeeCode}</span> : null}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
              )}
              <p className="text-xs text-[var(--text-secondary)]">{chosen.length ? `${chosen.length} chosen. Each gets their own form; all share one batch code so you can find them together.` : 'Choose people from one or more departments.'}</p>
            </div>
            ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5">
                <span className="apex-label">Department <span className="text-[var(--danger-text)]">*</span></span>
                <select value={departmentId} onChange={(event) => { setDepartmentId(event.target.value); setRecipientId(''); }} className="apex-input h-9 rounded-control px-3 text-sm" disabled={recipientsQuery.isLoading}>
                  <option value="">{recipientsQuery.isLoading ? 'Loading…' : 'Choose a department'}</option>
                  {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
                </select>
              </label>
              {/* Not inside a wrapping <label>: a click on a list row would re-open the list. */}
              <div className="grid gap-1.5">
                <label htmlFor="send-asset-form-employee" className="apex-label">Employee <span className="text-[var(--danger-text)]">*</span></label>
                <SearchableSelect id="send-asset-form-employee" value={recipientId} onChange={(event) => setRecipientId(event.target.value)} triggerClassName="apex-input h-9 rounded-control px-3 text-sm" disabled={!departmentId}>
                  <option value="">{departmentId ? 'Choose an employee' : 'Choose a department first'}</option>
                  {people.map((person) => <option key={person.id} value={person.id}>{person.name}{person.employeeCode ? ` · ${person.employeeCode}` : ''}</option>)}
                </SearchableSelect>
              </div>
              {recipient && (
                <p className="text-xs text-[var(--text-secondary)] sm:col-span-2">
                  Sends to <span className="font-medium text-[var(--text-primary)]">{recipient.email}</span>{recipient.designation ? ` · ${recipient.designation}` : ''}
                </p>
              )}
            </div>
            )}

            {recipientsQuery.isError && (
              <p className="text-sm text-[var(--danger-text)]">The employee list could not load. <button type="button" className="font-medium underline" onClick={() => recipientsQuery.refetch()}>Try again</button></p>
            )}
            {error && (
              <p role="alert" className="flex items-start gap-2 text-sm text-[var(--danger-text)]"><AlertCircle size={16} className="mt-0.5 shrink-0" />{error}</p>
            )}
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-[var(--border-subtle)] px-6 py-4 sm:flex-row sm:items-center sm:justify-end">
            <button type="button" onClick={onClose} className="apex-btn border border-[var(--accent)] bg-transparent text-[var(--accent-text)] hover:bg-[var(--accent-subtle)] rounded-control">Cancel</button>
            <button type="submit" disabled={pending} className="apex-btn apex-btn-primary inline-flex items-center justify-center gap-2 rounded-control disabled:opacity-50">
              <Send size={14} /> {pending ? 'Sending…' : (prefill ? chosen.length > 1 : several) ? `Send ${chosen.length || ''} forms`.replace('  ', ' ') : 'Send form'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
