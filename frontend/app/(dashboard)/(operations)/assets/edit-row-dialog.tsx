'use client';

import { FormEvent, useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import toast from 'react-hot-toast';
import { AlertCircle } from 'lucide-react';
import { Field, Shell } from './record-dialogs';

/**
 * Click a row in Registry, Rentals, Mobile & SIM or Repairs to correct any of its details,
 * like editing a cell in the workbook. Only changed fields are sent; every change is kept
 * in the Inventory audit trail. (Allocations have their own Edit; Requests and Asset forms
 * are not edited here.)
 */
export type EditableSection = 'registry' | 'rentals' | 'mobile' | 'repairs';

type Kind = 'text' | 'textarea' | 'date' | 'month' | 'number' | 'select';
type Spec = { key: string; label: string; kind?: Kind; required?: boolean; options?: Array<[string, string]>; disabled?: boolean; hint?: string; wide?: boolean };

const HELD = ['ALLOCATED', 'RESERVED', 'RETURN_PENDING'];
/** Sold and lost are final (set by Retire in HR Management -> Assets, with a reason). */
const FINAL = ['SOLD', 'LOST'];
const MANUAL = ['AVAILABLE', 'IN_REPAIR', 'RETURNED_TO_VENDOR', 'SCRAPPED'];
const YES_NO: Array<[string, string]> = [['true', 'Yes'], ['false', 'No']];
const label = (v: string) => v.charAt(0) + v.slice(1).toLowerCase().replaceAll('_', ' ');

function specsFor(section: EditableSection, row: any, types: any[]): Spec[] {
  if (section === 'registry') {
    const held = HELD.includes(row.status);
    const final = FINAL.includes(row.status);
    // A status this form does not know (typed elsewhere) is kept and shown as written, not swapped for the first option.
    const unknown = !held && !final && row.status && !MANUAL.includes(row.status);
    return [
      { key: 'assetCode', label: 'Asset ID', required: true },
      { key: 'assetTypeId', label: 'Type', kind: 'select', options: [['', 'No type'], ...types.filter(t => t.isActive || t.id === row.assetTypeId).map((t): [string, string] => [t.id, t.name])] },
      { key: 'brandModel', label: 'Brand / Model', required: true },
      { key: 'specification', label: 'Specification' },
      { key: 'modelNumber', label: 'Model No.' },
      { key: 'ownership', label: 'Owned / Rent', kind: 'select', options: [['OWNED', 'Owned'], ['RENTED', 'Rented']] },
      { key: 'vendorName', label: 'Vendor' },
      { key: 'acquisitionDate', label: 'Purchase / Intake', kind: 'date' },
      { key: 'vendorReturnDate', label: 'Vendor return', kind: 'date' },
      { key: 'purchaseCost', label: 'Purchase cost', kind: 'number' },
      { key: 'monthlyRent', label: 'Monthly rent', kind: 'number' },
      { key: 'chargerIncluded', label: 'Charger', kind: 'select', options: YES_NO },
      held
        ? { key: 'status', label: 'Status', kind: 'select', options: [[row.status, label(row.status)]], disabled: true, hint: 'Follows the assignment. Use Assign, Return or an asset form.' }
        : final
          ? { key: 'status', label: 'Status', kind: 'select', options: [[row.status, label(row.status)]], disabled: true, hint: 'Retired with a reason; sold and lost items keep this status.' }
          : { key: 'status', label: 'Status', kind: 'select', options: [...(unknown ? [row.status] : []), ...MANUAL].map((s): [string, string] => [s, label(s)]) },
      { key: 'notes', label: 'Notes', kind: 'textarea', wide: true },
    ];
  }
  if (section === 'rentals') return [
    { key: 'periodMonth', label: 'Month', kind: 'month', required: true },
    { key: 'employeeName', label: 'Employee' },
    { key: 'branch', label: 'Branch' },
    { key: 'vendorName', label: 'Vendor' },
    { key: 'modelName', label: 'Model' },
    { key: 'specification', label: 'Specification' },
    { key: 'monthlyRent', label: 'Monthly rent', kind: 'number', required: true },
    { key: 'approvedBy', label: 'Approved by' },
    { key: 'paid', label: 'Paid', kind: 'select', options: YES_NO },
  ];
  if (section === 'mobile') return [
    { key: 'employeeName', label: 'Employee', required: true },
    { key: 'branch', label: 'Branch' },
    { key: 'model', label: 'Model' },
    { key: 'simProvider', label: 'SIM provider', required: true },
    { key: 'phoneNumber', label: 'Assigned number', required: true },
    { key: 'plan', label: 'Plan' },
    { key: 'amount', label: 'Amount', kind: 'number' },
    { key: 'frequency', label: 'Frequency', kind: 'select', options: ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY'].map((s): [string, string] => [s, label(s)]) },
    { key: 'lastRechargeDate', label: 'Last recharge', kind: 'date' },
    { key: 'dueDate', label: 'Due date', kind: 'date' },
    { key: 'status', label: 'Status', kind: 'select', options: [['ACTIVE', 'Active'], ['INACTIVE', 'Inactive']] },
  ];
  return [
    { key: 'brand', label: 'Company / Brand', required: true },
    { key: 'specification', label: 'Specification' },
    { key: 'issues', label: 'Issues', kind: 'textarea', required: true, wide: true },
    { key: 'reportedDate', label: 'Reported', kind: 'date' },
    { key: 'repairingDate', label: 'Repair date', kind: 'date' },
    { key: 'expectedCompletionDate', label: 'Expected back', kind: 'date' },
    { key: 'completedDate', label: 'Completed', kind: 'date' },
    { key: 'repairVendor', label: 'Vendor' },
    { key: 'estimatedCost', label: 'Estimated cost', kind: 'number' },
    { key: 'finalCost', label: 'Final cost', kind: 'number' },
    { key: 'responsibility', label: 'Responsibility' },
    { key: 'outcome', label: 'Outcome' },
    { key: 'status', label: 'Status', kind: 'select', options: ['REPORTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'].map((s): [string, string] => [s, label(s)]) },
    { key: 'remarks', label: 'Remarks', kind: 'textarea', wide: true },
  ];
}

/** The row's value as the input shows it. */
function shownValue(spec: Spec, value: any): string {
  if (value === null || value === undefined) return '';
  if (spec.kind === 'date') return String(value).slice(0, 10);
  if (spec.kind === 'month') return String(value).slice(0, 7);
  if (typeof value === 'boolean') return String(value);
  return String(value);
}

const URLS: Record<EditableSection, (id: string) => string> = {
  registry: id => `/asset-registry/${id}`,
  rentals: id => `/assets/rentals/${id}`,
  mobile: id => `/assets/mobile/${id}`,
  repairs: id => `/assets/repairs/${id}`,
};

function titleFor(section: EditableSection, row: any) {
  if (section === 'registry') return { title: `Edit ${row.assetCode ?? 'asset'}`, subtitle: [row.assetType?.name, row.brandModel].filter(Boolean).join(' · ') || 'Asset' };
  if (section === 'rentals') return { title: `Edit rental · ${row.asset?.assetCode ?? 'asset'}`, subtitle: row.periodMonth ? new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(new Date(row.periodMonth)) : 'Rental' };
  if (section === 'mobile') return { title: `Edit ${row.phoneNumber ?? 'mobile & SIM'}`, subtitle: [row.employeeName, row.simProvider].filter(Boolean).join(' · ') };
  return { title: `Edit repair · ${row.asset?.assetCode ?? 'unmatched asset'}`, subtitle: row.brand ?? 'Repair' };
}

export function EditRowDialog({ section, row, types = [], onClose, onDone }: { section: EditableSection; row: any; types?: any[]; onClose: () => void; onDone: () => void }) {
  const specs = useMemo(() => specsFor(section, row, types), [section, row, types]);
  const start = useMemo(() => Object.fromEntries(specs.map(s => [s.key, shownValue(s, row[s.key])])), [specs, row]);
  const [form, setForm] = useState<Record<string, string>>(start);
  const [error, setError] = useState('');
  const changed = specs.filter(s => !s.disabled && form[s.key] !== start[s.key]);
  const save = useMutation({
    mutationFn: () => r(api.patch(URLS[section](row.id), Object.fromEntries(changed.map(s => {
      const v = form[s.key].trim();
      return [s.key, s.kind === 'month' && v ? `${v}-01` : v === '' ? null : v];
    })))),
    onSuccess: () => { toast.success('Saved'); onDone(); },
    onError: (e: any) => setError(e?.response?.data?.message ?? 'Could not save. Try again.'),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault(); setError('');
    if (!changed.length) return onClose();
    // Only what is being changed: an imported row missing a value can still be corrected field by field.
    const empty = changed.find(s => s.required && !form[s.key].trim());
    if (empty) return setError(`${empty.label} can’t be empty.`);
    save.mutate();
  };
  const { title, subtitle } = titleFor(section, row);
  const input = 'apex-input h-9 w-full rounded-control px-3 text-sm disabled:opacity-60';
  return <Shell title={title} subtitle={subtitle} onClose={onClose} onSubmit={submit} busy={save.isPending} submitLabel="Save changes">
    <div className="inventory-modal grid gap-4 sm:grid-cols-2">
      {specs.map(s => {
        const value = form[s.key] ?? '';
        const set = (v: string) => setForm(f => ({ ...f, [s.key]: v }));
        return <div key={s.key} className={s.wide ? 'sm:col-span-2' : undefined}>
          <Field label={s.label} required={s.required} hint={s.hint}>
            {s.kind === 'select'
              ? <select value={value} disabled={s.disabled} onChange={e => set(e.target.value)} className={input}>
                {!s.options?.some(([v]) => v === value) && <option value={value}>{value ? label(value) : '—'}</option>}
                {s.options?.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              : s.kind === 'textarea'
                ? <textarea value={value} onChange={e => set(e.target.value)} rows={2} maxLength={1000} className="apex-input w-full rounded-control px-3 py-2 text-sm" />
                : <input type={s.kind === 'number' ? 'number' : s.kind ?? 'text'} min={s.kind === 'number' ? 0 : undefined} step={s.kind === 'number' ? '0.01' : undefined} value={value} disabled={s.disabled} onChange={e => set(e.target.value)} maxLength={s.kind ? undefined : 200} className={`${input}${s.key === 'assetCode' ? ' uppercase' : ''}`} />}
          </Field>
        </div>;
      })}
    </div>
    {error && <p role="alert" className="flex items-start gap-2 text-sm text-[var(--danger-text)]"><AlertCircle size={16} className="mt-0.5 shrink-0" />{error}</p>}
  </Shell>;
}
