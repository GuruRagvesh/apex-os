'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import toast from 'react-hot-toast';
import { AlertCircle, Check, Search, X } from 'lucide-react';

type Person = { id: string; name: string; email: string; role: string | null; department: string | null };

/** Admins: choose who employees can name as "Issued by" / "Received by" on asset forms. */
export function IssuersDialog({ onClose }: { onClose: () => void }) {
  const settings = useQuery({ queryKey: ['asset-issuers'], queryFn: () => r<{ issuers: Array<{ id: string }>; people: Person[] }>(api.get('/asset-registry/issuers')) });
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const chosen = useMemo(() => picked ?? new Set((settings.data?.issuers ?? []).map((i) => i.id)), [picked, settings.data]);
  const people = useMemo(() => (settings.data?.people ?? [])
    .filter((p) => !query || `${p.name} ${p.department ?? ''}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => Number(chosen.has(b.id)) - Number(chosen.has(a.id)) || a.name.localeCompare(b.name)), [settings.data, query, chosen]);
  const toggle = (id: string) => { const next = new Set(chosen); if (next.has(id)) next.delete(id); else next.add(id); setPicked(next); };
  const save = useMutation({
    mutationFn: () => r(api.put('/asset-registry/issuers', { userIds: [...chosen] })),
    onSuccess: () => { toast.success('Saved who issues assets'); onClose(); },
    onError: (e: any) => setError(e?.response?.data?.message ?? 'Could not save. Try again.'),
  });
  // Esc closes it, like every Inventory pop-up (agreed 2026-11-26).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const submit = (e: FormEvent) => { e.preventDefault(); if (!chosen.size) return setError('Choose at least one person.'); setError(''); save.mutate(); };

  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(15,23,42,0.4)] sm:items-center sm:p-6">
    <div role="dialog" aria-modal="true" aria-labelledby="issuers-title" className="apex-modal flex max-h-[100dvh] w-full max-w-[520px] flex-col overflow-hidden rounded-panel sm:max-h-[calc(100dvh-3rem)]">
      <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-6 py-4">
          <div><h2 id="issuers-title" className="text-base font-semibold text-[var(--text-primary)]">Who issues assets</h2>
            <p className="mt-0.5 text-sm text-[var(--text-secondary)]">Only these people appear under "Issued by" and "Received by" on asset forms.</p></div>
          <button type="button" aria-label="Close" onClick={onClose} className="apex-btn apex-btn-ghost apex-btn-icon rounded-control"><X size={16} /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 py-4">
          <label className="relative block">
            <span className="sr-only">Search people</span>
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search people…" className="apex-input h-9 rounded-control pl-9 pr-3 text-sm" />
          </label>
          {settings.isLoading ? <p className="text-sm text-[var(--text-secondary)]">Loading…</p> : (
            <ul className="divide-y divide-[var(--border-subtle)] rounded-control border border-[var(--border-primary)]">
              {people.map((p) => <li key={p.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-[var(--bg-tertiary)]">
                  <input type="checkbox" checked={chosen.has(p.id)} onChange={() => toggle(p.id)} className="h-4 w-4 shrink-0 accent-[var(--accent)]" />
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium text-[var(--text-primary)]">{p.name}</span>
                    <span className="block truncate text-xs text-[var(--text-secondary)]">{[p.department, p.role?.replaceAll('_', ' ').toLowerCase()].filter(Boolean).join(' · ')}</span></span>
                </label>
              </li>)}
            </ul>
          )}
          {error && <p role="alert" className="flex items-start gap-2 text-sm text-[var(--danger-text)]"><AlertCircle size={16} className="mt-0.5 shrink-0" />{error}</p>}
        </div>
        <div className="flex flex-col-reverse gap-2 border-t border-[var(--border-subtle)] px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-sm text-[var(--text-secondary)]">{chosen.size} chosen</span>
          <div className="flex gap-2"><button type="button" onClick={onClose} className="apex-btn apex-btn-secondary rounded-control">Cancel</button>
            <button type="submit" disabled={save.isPending} className="apex-btn apex-btn-primary inline-flex items-center gap-2 rounded-control disabled:opacity-50"><Check size={14} /> {save.isPending ? 'Saving…' : 'Save'}</button></div>
        </div>
      </form>
    </div>
  </div>;
}
