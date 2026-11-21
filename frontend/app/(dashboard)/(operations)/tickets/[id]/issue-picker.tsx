'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import toast from 'react-hot-toast';
import { Send } from 'lucide-react';

export type IssueNeed = { key: string; label: string; approved: number; picked: number; remaining: number };
type FreeAsset = {
  id: string; assetCode: string; typeKey: string; brandModel: string; specification: string | null; serialNumber: string | null;
  ownership: string; entityName: string | null;
};
type NeedWithAssets = IssueNeed & { assets: FreeAsset[] };

const titleCase = (value: string) => value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
/** Blue outline, the secondary button style. */
const OUTLINE = 'apex-btn border border-[var(--accent)] bg-transparent text-[var(--accent-text)] hover:bg-[var(--accent-subtle)] rounded-control';

/**
 * HR, after approving: the free assets of each approved type. HR ticks the exact ones,
 * and the issuance form reaches the employee with them already filled in.
 */
export function IssuePicker({ requestId, recipientId, onSent, onEmptyForm }: {
  requestId: string; recipientId: string; onSent: () => unknown; onEmptyForm: () => void;
}) {
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const free = useQuery({
    queryKey: ['asset-ticket-free', requestId],
    queryFn: () => r<NeedWithAssets[]>(api.get(`/asset-tickets/${requestId}/free-assets`)),
    staleTime: 0,
  });
  const picked = Object.values(selected).flat();
  const send = useMutation({
    mutationFn: () => r(api.post('/asset-forms', { purpose: 'ASSIGN', scope: picked.length > 1 ? 'MULTIPLE' : 'SINGLE', recipientId, assetRequestId: requestId, assetIds: picked })),
    onSuccess: async () => { toast.success('Issuance form sent with the assets you picked'); setSelected({}); await free.refetch(); await onSent(); },
    onError: async (error: any) => { toast.error(error?.response?.data?.message ?? 'The form could not be sent'); await free.refetch(); },
  });

  if (free.isLoading) return <div className="mt-3 h-32 animate-pulse rounded-md bg-[var(--bg-secondary)]" />;
  if (free.isError) return <p className="mt-3 text-sm text-[var(--danger-text)]">Free assets could not load. <button type="button" onClick={() => free.refetch()} className="font-medium underline">Try again</button></p>;
  const needs = (free.data ?? []).filter((need) => need.remaining > 0);
  if (!needs.length) return null;

  const toggle = (need: NeedWithAssets, assetId: string) => setSelected((current) => {
    const list = current[need.key] ?? [];
    if (list.includes(assetId)) return { ...current, [need.key]: list.filter((id) => id !== assetId) };
    if (list.length >= need.remaining) return current;
    return { ...current, [need.key]: [...list, assetId] };
  });

  return (
    <div className="mt-3 space-y-3">
      <h3 className="text-sm font-medium text-[var(--text-primary)]">Pick the assets to issue</h3>
      {needs.map((need) => {
        const chosen = selected[need.key] ?? [];
        const full = chosen.length >= need.remaining;
        return (
          <div key={need.key} className="overflow-hidden rounded-md border border-[var(--border-primary)]">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-secondary)] px-3 py-2 text-sm">
              <span className="font-medium text-[var(--text-primary)]">{titleCase(need.label)}</span>
              <span className={`tabular-nums ${need.assets.length ? 'text-[var(--text-secondary)]' : 'text-[var(--danger-text)]'}`}>
                {chosen.length} of {need.remaining} picked · {need.assets.length} free
              </span>
            </div>
            {need.assets.length === 0 ? (
              <p className="px-3 py-3 text-sm text-[var(--danger-text)]">None free right now.</p>
            ) : (
              <div className="max-h-64 overflow-y-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-[var(--surface-card)] text-left text-xs text-[var(--text-tertiary)]">
                    <tr className="border-b border-[var(--border-subtle)]">
                      <th scope="col" className="w-10 px-3 py-2"><span className="sr-only">Pick</span></th>
                      <th scope="col" className="px-3 py-2 font-medium">Asset ID</th>
                      <th scope="col" className="px-3 py-2 font-medium">Brand / model</th>
                      <th scope="col" className="hidden px-3 py-2 font-medium md:table-cell">Specification</th>
                      <th scope="col" className="hidden px-3 py-2 font-medium sm:table-cell">Serial number</th>
                      <th scope="col" className="hidden px-3 py-2 font-medium lg:table-cell">Ownership</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {need.assets.map((asset) => {
                      const on = chosen.includes(asset.id);
                      const disabled = !on && full;
                      return (
                        <tr key={asset.id} onClick={() => !disabled && toggle(need, asset.id)}
                          className={`${disabled ? 'opacity-50' : 'cursor-pointer hover:bg-[var(--bg-tertiary)]'} ${on ? 'bg-[var(--accent-subtle)]' : ''}`}>
                          <td className="px-3 py-2">
                            <input type="checkbox" checked={on} disabled={disabled} aria-label={`Pick ${asset.assetCode}`}
                              onClick={(event) => event.stopPropagation()} onChange={() => toggle(need, asset.id)} className="h-4 w-4 accent-[var(--accent)]" />
                          </td>
                          <td className="px-3 py-2 font-medium tabular-nums text-[var(--text-primary)]">{asset.assetCode}</td>
                          <td className="px-3 py-2 text-[var(--text-primary)]">{asset.brandModel}</td>
                          <td className="hidden px-3 py-2 text-[var(--text-secondary)] md:table-cell">{asset.specification ?? '—'}</td>
                          <td className="hidden px-3 py-2 text-[var(--text-secondary)] sm:table-cell">{asset.serialNumber ?? '—'}</td>
                          <td className="hidden px-3 py-2 text-[var(--text-secondary)] lg:table-cell">{asset.ownership === 'RENTED' ? `Rental · ${asset.entityName ?? '—'}` : 'Company'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <button type="button" onClick={onEmptyForm} className={OUTLINE}>Send without picking</button>
        <button type="button" disabled={!picked.length || send.isPending} onClick={() => send.mutate()} className="apex-btn apex-btn-primary inline-flex items-center gap-2 rounded-control disabled:opacity-50">
          <Send size={14} /> {send.isPending ? 'Sending…' : `Send issuance form${picked.length ? ` (${picked.length})` : ''}`}
        </button>
      </div>
    </div>
  );
}
