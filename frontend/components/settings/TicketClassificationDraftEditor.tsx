'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { departmentsApi } from '@apex/core-organization-departments/api';

export type ClassificationSubtype = { id: string | null; name: string; order: number };
export type ClassificationType = {
  id: string | null; name: string; departmentId: string | null; isGlobal: boolean; order: number;
  subtypes: ClassificationSubtype[];
};
export type ClassificationConfig = { baseFingerprint: string; types: ClassificationType[] };

export function TicketClassificationDraftEditor({ config, onChange }: {
  config: ClassificationConfig;
  onChange: (config: ClassificationConfig) => void;
}) {
  const [departmentId, setDepartmentId] = useState<string>('global');
  const [search, setSearch] = useState('');
  const { data: departments = [] } = useQuery<any[]>({ queryKey: ['departments', 'all'], queryFn: departmentsApi.getAllCompany });
  const update = (index: number, next: ClassificationType) => {
    const types = [...config.types]; types[index] = next; onChange({ ...config, types });
  };
  const visible = config.types.map((type, index) => ({ type, index })).filter(({ type }) =>
    type.departmentId === (departmentId === 'global' ? null : departmentId) &&
    (!search.trim() || `${type.name} ${type.subtypes.map((subtype) => subtype.name).join(' ')}`.toLocaleLowerCase().includes(search.toLocaleLowerCase().trim()))
  );
  return <div className="apex-card space-y-4 p-5 sm:p-6">
    <div><h3 className="font-semibold text-[var(--text-primary)]">Ticket types and subtypes</h3>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">Changes stay in a draft until you publish them. Publishing updates ticket choices immediately. Types used by existing tickets cannot be removed.</p></div>
    <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
      <label><span className="apex-label">Department</span><select className="apex-input mt-1 w-full" value={departmentId} onChange={(event) => setDepartmentId(event.target.value)}>
        <option value="global">Global</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
      </select></label>
      <label><span className="apex-label">Find a type or subtype</span><input className="apex-input mt-1 w-full" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search classification" /></label>
    </div>
    <div className="space-y-3">{visible.map(({ type, index }) => <div key={type.id ?? `new-${index}`} className="rounded-xl border border-[var(--border-subtle)] p-4">
      <div className="flex flex-wrap items-end gap-2"><label className="min-w-[180px] flex-1"><span className="apex-label">Type</span><input className="apex-input mt-1 w-full" value={type.name} maxLength={100} onChange={(event) => update(index, { ...type, name: event.target.value })} /></label>
        <label className="w-24"><span className="apex-label">Order</span><input className="apex-input mt-1 w-full" type="number" min={0} max={100000} value={type.order} onChange={(event) => update(index, { ...type, order: Number(event.target.value) })} /></label>
        <button type="button" className="apex-btn apex-btn-secondary inline-flex items-center gap-1 text-sm" onClick={() => onChange({ ...config, types: config.types.filter((_, position) => position !== index) })}><Trash2 size={15} />Remove type</button></div>
      <div className="mt-3 space-y-2">{type.subtypes.map((subtype, subtypeIndex) => <div key={subtype.id ?? `new-${subtypeIndex}`} className="flex items-end gap-2">
        <label className="flex-1"><span className="apex-label">Subtype {subtypeIndex + 1}</span><input className="apex-input mt-1 w-full" value={subtype.name} maxLength={100} onChange={(event) => update(index, { ...type, subtypes: type.subtypes.map((row, position) => position === subtypeIndex ? { ...row, name: event.target.value } : row) })} /></label>
        <label className="w-24"><span className="apex-label">Order</span><input className="apex-input mt-1 w-full" type="number" min={0} max={100000} value={subtype.order} onChange={(event) => update(index, { ...type, subtypes: type.subtypes.map((row, position) => position === subtypeIndex ? { ...row, order: Number(event.target.value) } : row) })} /></label>
        <button type="button" className="apex-btn apex-btn-secondary" aria-label={`Remove subtype ${subtype.name || subtypeIndex + 1}`} onClick={() => update(index, { ...type, subtypes: type.subtypes.filter((_, position) => position !== subtypeIndex) })}><Trash2 size={15} /></button></div>)}</div>
      <button type="button" className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-[var(--accent)]" onClick={() => update(index, { ...type, subtypes: [...type.subtypes, { id: null, name: '', order: type.subtypes.length }] })}><Plus size={15} />Add subtype</button>
    </div>)}{visible.length === 0 && <p className="rounded-xl border border-dashed border-[var(--border-subtle)] p-5 text-sm text-[var(--text-secondary)]">No ticket types in this view.</p>}</div>
    <button type="button" className="apex-btn apex-btn-secondary inline-flex items-center gap-1" onClick={() => onChange({ ...config, types: [...config.types, { id: null, name: '', departmentId: departmentId === 'global' ? null : departmentId, isGlobal: departmentId === 'global', order: visible.length, subtypes: [] }] })}><Plus size={16} />Add ticket type</button>
  </div>;
}
