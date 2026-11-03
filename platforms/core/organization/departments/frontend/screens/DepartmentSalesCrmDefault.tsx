'use client';

// Department-level Sales CRM default (Phase 0E). Admin / Super Admin only.
//
// The flag is set on this department's id; it is never inferred from the
// department's name. Before saving, the backend previews exactly who would
// gain or lose workspace access, and explicit denials keep overriding the
// department. Every change needs a reason and is audited.

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Handshake } from 'lucide-react';
import { salesCrmAccessApi } from '@apex/sales-crm-shared/api';

export function DepartmentSalesCrmDefault({ departmentId }: { departmentId: string }) {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['sales-crm-access', 'departments'], queryFn: () => salesCrmAccessApi.departments(), retry: false });
  const current = (list.data ?? []).find((d) => d.id === departmentId);
  const [target, setTarget] = useState<boolean | null>(null);
  const [reason, setReason] = useState('');
  const preview = useQuery({
    queryKey: ['sales-crm-access', 'department-preview', departmentId, target],
    queryFn: () => salesCrmAccessApi.departmentPreview(departmentId, target as boolean),
    enabled: target !== null,
    retry: false,
  });
  const save = useMutation({
    mutationFn: () => salesCrmAccessApi.setDepartment(departmentId, target as boolean, reason.trim()),
    onSuccess: async () => {
      toast.success('Department Sales CRM default saved');
      setTarget(null);
      setReason('');
      await qc.invalidateQueries({ queryKey: ['sales-crm-access'] });
    },
    onError: (err: any) => toast.error(err?.message || 'Could not save the department default'),
  });

  if (list.isError) return null; // not an administrator: nothing to show
  if (!current) return null;

  return (
    <section className="apex-card p-5 space-y-3" aria-labelledby={`dept-crm-${departmentId}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Handshake size={18} aria-hidden />
        <h2 id={`dept-crm-${departmentId}`} className="font-semibold" style={{ color: 'var(--text-primary)' }}>Sales CRM default access</h2>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${current.salesCrmDefaultAccess ? 'bg-emerald-100 text-emerald-800 ring-emerald-200' : 'bg-slate-100 text-slate-700 ring-slate-200'}`}>
          {current.salesCrmDefaultAccess ? 'On' : 'Off'}
        </span>
      </div>
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        When on, every active member of this department can open the Sales CRM workspace. Functions and explicit denials set per person still apply. A person with an explicit denial stays denied.
      </p>
      {target === null ? (
        <button type="button" className="apex-btn apex-btn-secondary py-1.5 text-sm" onClick={() => setTarget(!current.salesCrmDefaultAccess)}>
          {current.salesCrmDefaultAccess ? 'Turn off…' : 'Turn on…'}
        </button>
      ) : (
        <div className="space-y-3 rounded-lg p-3" style={{ border: '1px solid var(--border-secondary)' }}>
          {preview.isLoading && <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Checking who is affected…</p>}
          {preview.data && (
            <div className="text-sm space-y-1" aria-live="polite" style={{ color: 'var(--text-primary)' }}>
              <p>
                {target ? `${preview.data.gaining} of ${preview.data.activeUsers} active members would gain access.` : `${preview.data.losing} of ${preview.data.activeUsers} active members would lose access.`}
                {preview.data.explicitDenials > 0 && ` ${preview.data.explicitDenials} with an explicit denial stay denied.`}
              </p>
              <ul className="max-h-40 overflow-y-auto text-xs space-y-0.5" style={{ color: 'var(--text-secondary)' }}>
                {preview.data.users.filter((u: any) => u.changes || u.note).map((u: any) => (
                  <li key={u.id}>{u.name}{u.employeeId ? ` (${u.employeeId})` : ''}: {u.changes ? (target ? 'gains access' : 'loses access') : u.note}</li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <label className="apex-label" htmlFor={`dept-crm-reason-${departmentId}`}>Reason *</label>
            <textarea id={`dept-crm-reason-${departmentId}`} rows={2} className="apex-input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Approved mapping, ticket or decision reference" />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="apex-btn apex-btn-primary py-1.5 text-sm disabled:opacity-50" disabled={save.isPending || reason.trim().length < 3 || !preview.data} onClick={() => save.mutate()}>
              {save.isPending ? 'Saving…' : target ? 'Turn on Sales CRM default' : 'Turn off Sales CRM default'}
            </button>
            <button type="button" className="apex-btn apex-btn-secondary py-1.5 text-sm" onClick={() => { setTarget(null); setReason(''); }}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}
