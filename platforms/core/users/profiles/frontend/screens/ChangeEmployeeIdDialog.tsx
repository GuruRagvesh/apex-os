'use client';

import { FormEvent, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import { PeoplePopup, peopleBtn } from '@apex/shared-ui';
import toast from 'react-hot-toast';
import { AlertCircle, Check, IdCard } from 'lucide-react';

const inputCls = 'h-10 w-full rounded-[12px] border border-[var(--border-secondary)] bg-[var(--surface-card)] px-3 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]';

/**
 * HR / admin / super admin: set or correct a person's company Employee ID
 * (OWN + 4 digits). It must be unique; the old value and the reason are logged.
 */
export function ChangeEmployeeIdDialog({ userId, name, current, onClose, onDone }: { userId: string; name: string; current: string | null; onClose: () => void; onDone: () => void }) {
  const [employeeId, setEmployeeId] = useState(current && /^OWN\d{4}$/.test(current) ? current : '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const save = useMutation({
    mutationFn: (code: string) => r<{ message: string }>(api.patch(`/users/${userId}/employee-id`, { employeeId: code, reason })),
    onSuccess: (out) => { toast.success(out?.message ?? 'Employee ID saved'); onDone(); },
    onError: (e: any) => setError(e?.response?.data?.message ?? e?.message ?? 'Could not save. Try again.'),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault(); setError('');
    const code = employeeId.trim().toUpperCase();
    if (!/^OWN\d{4}$/.test(code)) return setError('Use OWN followed by 4 digits, like OWN0027.');
    if (reason.trim().length < 5) return setError('Add the reason for the change.');
    setEmployeeId(code);
    save.mutate(code);
  };
  return (
    <PeoplePopup
      title="Change Employee ID"
      subtitle={`${name} · now ${current || 'not set'}`}
      icon={<IdCard size={18} />}
      width={460}
      onClose={onClose}
      busy={save.isPending}
      labelledBy="change-employee-id-title"
      footer={<>
        <button type="button" onClick={onClose} className={peopleBtn.outline}>Cancel</button>
        <button type="submit" form="change-employee-id-form" disabled={save.isPending} className={peopleBtn.primary}><Check size={14} /> {save.isPending ? 'Saving…' : 'Save'}</button>
      </>}
    >
      <form id="change-employee-id-form" onSubmit={submit} className="space-y-4">
        <label className="grid gap-1.5"><span className="text-[14px] font-semibold text-[var(--text-primary)]">Employee ID <span className="text-[var(--danger-text)]">*</span></span>
          <input value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} maxLength={7} placeholder="OWN0027" className={`${inputCls} font-mono uppercase`} />
          <span className="text-[12px] text-[var(--text-secondary)]">OWN followed by 4 digits. It must not belong to anyone else.</span>
        </label>
        <label className="grid gap-1.5"><span className="text-[14px] font-semibold text-[var(--text-primary)]">Reason <span className="text-[var(--danger-text)]">*</span></span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Company ID from HR's employee list" className={inputCls} />
          <span className="text-[12px] text-[var(--text-secondary)]">Saved with the change in the activity log.</span>
        </label>
        {error && <p role="alert" className="flex items-start gap-2 text-[14px] text-[var(--danger-text)]"><AlertCircle size={16} className="mt-0.5 shrink-0" />{error}</p>}
      </form>
    </PeoplePopup>
  );
}
