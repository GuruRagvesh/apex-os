'use client';

import { FormEvent, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import toast from 'react-hot-toast';
import { AlertCircle, Check, X } from 'lucide-react';

/**
 * HR / admin / super admin: set or correct a person's company Employee ID
 * (OWN + 4 digits). It must be unique; the old value and the reason are logged.
 */
export function ChangeEmployeeIdDialog({ userId, name, current, onClose, onDone }: { userId: string; name: string; current: string | null; onClose: () => void; onDone: () => void }) {
  const [employeeId, setEmployeeId] = useState(current && /^OWN\d{4}$/.test(current) ? current : '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const save = useMutation({
    mutationFn: () => r<{ message: string }>(api.patch(`/users/${userId}/employee-id`, { employeeId, reason })),
    onSuccess: (out) => { toast.success(out?.message ?? 'Employee ID saved'); onDone(); },
    onError: (e: any) => setError(e?.response?.data?.message ?? e?.message ?? 'Could not save. Try again.'),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault(); setError('');
    const code = employeeId.trim().toUpperCase();
    if (!/^OWN\d{4}$/.test(code)) return setError('Use OWN followed by 4 digits, like OWN0027.');
    if (reason.trim().length < 5) return setError('Add the reason for the change.');
    setEmployeeId(code);
    save.mutate();
  };
  return <div className="fixed inset-0 z-[100] flex items-end justify-center bg-[rgba(15,23,42,0.4)] sm:items-center sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-labelledby="change-employee-id-title" className="apex-modal flex w-full max-w-[460px] flex-col overflow-hidden rounded-panel">
      <form onSubmit={submit}>
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-6 py-4">
          <div><h2 id="change-employee-id-title" className="text-base font-semibold text-[var(--text-primary)]">Change Employee ID</h2>
            <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{name} · now {current || 'not set'}</p></div>
          <button type="button" aria-label="Close" onClick={onClose} className="apex-btn apex-btn-ghost apex-btn-icon rounded-control"><X size={16} /></button>
        </div>
        <div className="space-y-4 px-6 py-5">
          <label className="grid gap-1.5"><span className="apex-label">Employee ID <span className="text-[var(--danger-text)]">*</span></span>
            <input value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} maxLength={7} placeholder="OWN0027" className="apex-input h-9 rounded-control px-3 font-mono text-sm uppercase" />
            <span className="text-xs text-[var(--text-secondary)]">OWN followed by 4 digits. It must not belong to anyone else.</span>
          </label>
          <label className="grid gap-1.5"><span className="apex-label">Reason <span className="text-[var(--danger-text)]">*</span></span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Company ID from HR's employee list" className="apex-input h-9 rounded-control px-3 text-sm" />
            <span className="text-xs text-[var(--text-secondary)]">Saved with the change in the activity log.</span>
          </label>
          {error && <p role="alert" className="flex items-start gap-2 text-sm text-[var(--danger-text)]"><AlertCircle size={16} className="mt-0.5 shrink-0" />{error}</p>}
        </div>
        <div className="flex flex-col-reverse gap-2 border-t border-[var(--border-subtle)] px-6 py-4 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="apex-btn apex-btn-secondary rounded-control">Cancel</button>
          <button type="submit" disabled={save.isPending} className="apex-btn apex-btn-primary inline-flex items-center justify-center gap-2 rounded-control disabled:opacity-50"><Check size={14} /> {save.isPending ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </div>
  </div>;
}
