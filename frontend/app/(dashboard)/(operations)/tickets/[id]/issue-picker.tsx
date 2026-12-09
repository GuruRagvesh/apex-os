'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import toast from 'react-hot-toast';
import { Send } from 'lucide-react';
import { BTN, CAPS, OUTLINE, PRIMARY } from './asset-ui';

export type IssueNeed = { key: string; label: string; approved: number; picked: number; remaining: number };
export type FreeAsset = {
  id: string; assetCode: string; typeKey: string; brandModel: string; specification: string | null; serialNumber: string | null;
  ownership: string; entityName: string | null;
};
export type NeedWithAssets = IssueNeed & { assets: FreeAsset[] };

const titleCase = (value: string) => value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();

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

  if (free.isLoading) return <div className="mt-5 h-32 animate-pulse rounded-[14px] bg-[var(--bg-tertiary)]" />;
  if (free.isError) return <p className="mt-5 text-[14px] text-[var(--danger-text)]">Free assets could not load. <button type="button" onClick={() => free.refetch()} className="font-semibold underline">Try again</button></p>;
  const needs = (free.data ?? []).filter((need) => need.remaining > 0);
  if (!needs.length) return null;

  const toggle = (need: NeedWithAssets, assetId: string) => setSelected((current) => {
    const list = current[need.key] ?? [];
    if (list.includes(assetId)) return { ...current, [need.key]: list.filter((id) => id !== assetId) };
    if (list.length >= need.remaining) return current;
    return { ...current, [need.key]: [...list, assetId] };
  });

  return (
    <div className="mt-5 space-y-4">
      <h3 className="text-[16px] font-bold leading-6 text-[var(--text-primary)]">Pick the assets to issue</h3>
      {needs.map((need) => {
        const chosen = selected[need.key] ?? [];
        const full = chosen.length >= need.remaining;
        return (
          <div key={need.key} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span className={CAPS}>{titleCase(need.label)}</span>
              <span className={`text-[12px] font-semibold tabular-nums ${need.assets.length ? 'text-[var(--text-secondary)]' : 'text-[var(--danger-text)]'}`}>
                {chosen.length} of {need.remaining} picked · {need.assets.length} free
              </span>
            </div>
            {need.assets.length === 0 ? (
              <p className="rounded-[14px] border border-[var(--border-primary)] px-3 py-3 text-[14px] text-[var(--danger-text)]">None free right now.</p>
            ) : (
              <div className="overflow-hidden rounded-[14px] border border-[var(--border-primary)]">
                <div className="max-h-64 overflow-y-auto">
                  <table className="w-full table-fixed text-[14px]">
                    <thead className="sticky top-0 z-[1] bg-[var(--bg-tertiary)] text-left text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)] [&_th]:align-bottom [&_th]:overflow-hidden">
                      <tr className="border-b border-[var(--border-primary)]">
                        <th scope="col" className="w-11 px-3 py-2.5"><span className="sr-only">Pick</span></th>
                        <th scope="col" className="w-[13%] px-3 py-2.5 font-bold">Asset ID</th>
                        <th scope="col" className="w-[18%] px-3 py-2.5 font-bold">Brand / model</th>
                        <th scope="col" className="hidden w-[25%] px-3 py-2.5 font-bold md:table-cell">Specification</th>
                        <th scope="col" className="hidden w-[18%] px-3 py-2.5 font-bold sm:table-cell">Serial number</th>
                        <th scope="col" className="hidden w-[18%] px-3 py-2.5 font-bold lg:table-cell">Ownership</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-primary)]">
                      {need.assets.map((asset) => {
                        const on = chosen.includes(asset.id);
                        const disabled = !on && full;
                        return (
                          <tr key={asset.id} onClick={() => !disabled && toggle(need, asset.id)}
                            className={`${disabled ? 'opacity-50' : 'cursor-pointer hover:bg-[var(--bg-tertiary)]'} ${on ? 'bg-[var(--accent-subtle)]' : ''}`}>
                            <td className="px-3 py-3 align-middle">
                              <input type="checkbox" checked={on} disabled={disabled} aria-label={`Pick ${asset.assetCode}`}
                                onClick={(event) => event.stopPropagation()} onChange={() => toggle(need, asset.id)} className="h-[18px] w-[18px] accent-[var(--accent)]" />
                            </td>
                            <td className="px-3 py-3 font-semibold tabular-nums text-[var(--text-primary)] [overflow-wrap:anywhere]">{asset.assetCode}</td>
                            <td className="px-3 py-3 text-[var(--text-primary)] [overflow-wrap:anywhere]">{asset.brandModel}</td>
                            <td className="hidden px-3 py-3 text-[var(--text-secondary)] [overflow-wrap:anywhere] md:table-cell">{asset.specification ?? '—'}</td>
                            <td className="hidden px-3 py-3 text-[var(--text-secondary)] [overflow-wrap:anywhere] sm:table-cell">{asset.serialNumber ?? '—'}</td>
                            <td className="hidden px-3 py-3 text-[var(--text-secondary)] [overflow-wrap:anywhere] lg:table-cell">{asset.ownership === 'RENTED' ? `Rental · ${asset.entityName ?? '—'}` : 'Company'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" onClick={onEmptyForm} className={`${BTN} ${OUTLINE}`}>Send without picking</button>
        <button type="button" disabled={!picked.length || send.isPending} onClick={() => send.mutate()} className={`${BTN} ${PRIMARY}`}>
          <Send size={16} strokeWidth={1.8} /> {send.isPending ? 'Sending…' : `Send issuance form${picked.length ? ` (${picked.length})` : ''}`}
        </button>
      </div>
    </div>
  );
}
