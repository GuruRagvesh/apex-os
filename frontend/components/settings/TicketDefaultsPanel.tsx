'use client';

import { useState } from 'react';
import { usersApi } from '@apex/core-users/api';
import toast from 'react-hot-toast';
import { Select } from '@apex/shared-ui';
import { X } from 'lucide-react';

export type TicketDefaults = { autoAssign: boolean; defaultPriority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' };
export const DEFAULT_TICKET_DEFAULTS: TicketDefaults = { autoAssign: true, defaultPriority: 'MEDIUM' };

export function readTicketDefaults(value: any): TicketDefaults {
  return {
    autoAssign: typeof value?.autoAssign === 'boolean' ? value.autoAssign : true,
    defaultPriority: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(value?.defaultPriority) ? value.defaultPriority : 'MEDIUM',
  };
}

export function TicketDefaultsPanel({ value, onSaved, onClose }: { value: TicketDefaults; onSaved: (value: TicketDefaults) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      await usersApi.updatePreferences(draft);
      onSaved(draft);
      toast.success('Ticket defaults saved');
      onClose();
    } catch (error: any) { toast.error(error?.message || 'Could not save ticket defaults'); }
    finally { setSaving(false); }
  };

  // DESIGN.md inline box: white, 20px corners, 20px title with × on its row, 40px fields.
  return <section className="mb-4 w-full min-w-0 max-w-[420px] space-y-4 rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-4 shadow-[0_1px_2px_rgba(0,11,43,.04),0_8px_24px_rgba(0,11,43,.05)] sm:p-5" aria-label="My ticket defaults">
    <div className="flex items-center justify-between gap-2">
      <h3 className="m-0 min-w-0 text-[20px] font-bold leading-7 text-[var(--text-primary)]" title="Used for new task rows only; you can still change each ticket.">My ticket defaults</h3>
      <button type="button" onClick={onClose} aria-label="Close ticket defaults" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"><X size={16} strokeWidth={1.8} /></button>
    </div>
    <label className="flex cursor-pointer items-start gap-2 text-[14px] leading-5 text-[var(--text-primary)]"><input type="checkbox" className="mt-px h-[18px] w-[18px] shrink-0 accent-[var(--accent)]" checked={draft.autoAssign} onChange={(event) => setDraft((current) => ({ ...current, autoAssign: event.target.checked }))} /><span className="min-w-0">Assign tasks I create to me when my department is selected</span></label>
    <label className="block"><span className="mb-1.5 block text-[12px] font-bold leading-4 text-[var(--text-secondary)]">Default priority</span><Select triggerClassName="apex-input h-10 !rounded-[12px] !border-[var(--border-primary)] !bg-[var(--surface-card)] text-[14px] focus:!border-[var(--accent)]" value={draft.defaultPriority} onChange={(event) => setDraft((current) => ({ ...current, defaultPriority: event.target.value as TicketDefaults['defaultPriority'] }))}>{['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((priority) => <option key={priority} value={priority}>{priority}</option>)}</Select></label>
    <div className="flex justify-end"><button type="button" onClick={save} disabled={saving} className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-[12px] border border-[var(--accent)] bg-[var(--accent)] px-3 text-[14px] font-semibold text-white enabled:hover:border-[var(--accent-hover)] enabled:hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50">{saving ? 'Saving…' : 'Save ticket defaults'}</button></div>
  </section>;
}
