'use client';

import { useQuery } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import { Minus, Plus, X } from 'lucide-react';

/**
 * The asset part of a Help ticket (asset tickets go to HR). Three kinds:
 * New asset (types + quantity), Return (my assets + condition + reason) and
 * Replace (my assets + what is wrong). Backend: asset-ticket-rules.ts.
 */
export type AssetKind = 'NEW' | 'RETURN' | 'REPLACE';
export type AssetDraft = {
  kind: AssetKind;
  /** NEW: asset type -> { quantity, note }. RETURN/REPLACE: asset id -> { condition, note, problem }. */
  picks: Record<string, { quantity?: number; note?: string; condition?: 'GOOD' | 'DAMAGED'; problem?: string }>;
  returnReason: '' | 'LEAVING' | 'VENDOR' | 'NOT_NEEDED';
  lastWorkingDay: string;
};
type HeldAsset = { id: string; assetCode: string; assetType: string | null; brandModel: string | null };
type Options = { types: string[]; held: HeldAsset[]; handlerName: string | null };

export const emptyAssetDraft = (): AssetDraft => ({ kind: 'NEW', picks: {}, returnReason: '', lastWorkingDay: '' });

const KINDS: Array<{ value: AssetKind; label: string }> = [
  { value: 'NEW', label: 'New asset' },
  { value: 'RETURN', label: 'Return' },
  { value: 'REPLACE', label: 'Replace' },
];
const REASONS: Array<{ value: AssetDraft['returnReason']; label: string }> = [
  { value: 'LEAVING', label: 'Leaving the company' },
  { value: 'VENDOR', label: 'Vendor wants it back' },
  { value: 'NOT_NEEDED', label: 'Not needed any more' },
];

export function useAssetTicketOptions(enabled: boolean) {
  return useQuery({
    queryKey: ['asset-ticket-options'],
    queryFn: () => r<Options>(api.get('/asset-tickets/options')),
    enabled,
    staleTime: 60_000,
  });
}

/** Client-side checks; the server repeats them. */
export function assetDraftErrors(draft: AssetDraft): string[] {
  const picks = Object.entries(draft.picks);
  if (!picks.length) return [draft.kind === 'NEW' ? 'Choose at least one asset you need' : 'Choose at least one of your assets'];
  const errors: string[] = [];
  if (draft.kind === 'RETURN') {
    if (picks.some(([, pick]) => !pick.condition)) errors.push('Choose the condition of each asset');
    if (!draft.returnReason) errors.push('Choose why you are returning the assets');
    if (draft.returnReason === 'LEAVING' && !draft.lastWorkingDay) errors.push('Give your last working day');
  }
  if (draft.kind === 'REPLACE' && picks.some(([, pick]) => !pick.problem?.trim())) errors.push('Say what is wrong with each asset');
  return errors;
}

export function assetDraftPayload(draft: AssetDraft) {
  const items = Object.entries(draft.picks).map(([key, pick]) => draft.kind === 'NEW'
    ? { assetType: key, quantity: pick.quantity ?? 1, note: pick.note?.trim() || undefined }
    : { assetId: key, condition: pick.condition, note: pick.note?.trim() || undefined, problem: pick.problem?.trim() || undefined });
  return {
    kind: draft.kind, items,
    returnReason: draft.kind === 'RETURN' ? draft.returnReason || undefined : undefined,
    lastWorkingDay: draft.kind === 'RETURN' && draft.returnReason === 'LEAVING' ? draft.lastWorkingDay || undefined : undefined,
  };
}

export function AssetTicketFields({ id, draft, onChange, options, loading }: {
  id: (field: string) => string;
  draft: AssetDraft;
  onChange: (draft: AssetDraft) => void;
  options: Options | undefined;
  loading: boolean;
}) {
  const set = (patch: Partial<AssetDraft>) => onChange({ ...draft, ...patch });
  const setPick = (key: string, patch: AssetDraft['picks'][string]) => set({ picks: { ...draft.picks, [key]: { ...draft.picks[key], ...patch } } });
  const toggle = (key: string) => {
    const next = { ...draft.picks };
    if (next[key]) delete next[key]; else next[key] = draft.kind === 'NEW' ? { quantity: 1 } : {};
    set({ picks: next });
  };
  const today = new Date().toISOString().slice(0, 10);
  const held = options?.held ?? [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Asset request type">
        {KINDS.map((kind) => (
          <button key={kind.value} type="button" role="radio" aria-checked={draft.kind === kind.value}
            onClick={() => draft.kind !== kind.value && onChange({ ...emptyAssetDraft(), kind: kind.value })}
            className={`rounded-control border px-3 py-1.5 text-sm font-medium transition-colors ${draft.kind === kind.value ? 'border-indigo-400 bg-indigo-50 text-indigo-600' : 'border-[var(--border-primary)] text-[var(--text-secondary)]'}`}>
            {kind.label}
          </button>
        ))}
        {options?.handlerName && <span className="text-xs text-[var(--text-tertiary)]">To HR: {options.handlerName}</span>}
      </div>

      {loading ? <div className="h-20 animate-pulse rounded-control bg-[var(--bg-secondary)]" /> : draft.kind === 'NEW' ? (
        <fieldset>
          <legend className="apex-label">Assets needed *</legend>
          <div className="flex flex-wrap gap-2">
            {(options?.types ?? []).map((type) => {
              const picked = draft.picks[type];
              return picked ? (
                <span key={type} className="inline-flex items-center gap-1 rounded-control border border-indigo-300 bg-indigo-50 px-2 py-1 text-sm text-indigo-700">
                  {type}
                  <button type="button" aria-label={`Fewer ${type}`} onClick={() => setPick(type, { quantity: Math.max(1, (picked.quantity ?? 1) - 1) })} className="rounded p-0.5 hover:bg-indigo-100"><Minus size={12} /></button>
                  <span className="min-w-4 text-center text-xs font-semibold" aria-label={`${type} quantity`}>{picked.quantity ?? 1}</span>
                  <button type="button" aria-label={`More ${type}`} onClick={() => setPick(type, { quantity: Math.min(10, (picked.quantity ?? 1) + 1) })} className="rounded p-0.5 hover:bg-indigo-100"><Plus size={12} /></button>
                  <button type="button" aria-label={`Remove ${type}`} onClick={() => toggle(type)} className="rounded p-0.5 hover:bg-indigo-100"><X size={12} /></button>
                </span>
              ) : (
                <button key={type} type="button" onClick={() => toggle(type)} className="rounded-control border border-[var(--border-primary)] px-2.5 py-1 text-sm text-[var(--text-secondary)] hover:border-indigo-300">{type}</button>
              );
            })}
          </div>
        </fieldset>
      ) : (
        <fieldset className="space-y-2">
          <legend className="apex-label">{draft.kind === 'RETURN' ? 'Assets to return *' : 'Assets to replace *'}</legend>
          {!held.length ? <p className="text-sm text-[var(--text-tertiary)]">No assets are assigned to you in Apex.</p> : held.map((asset) => {
            const picked = draft.picks[asset.id];
            const name = [asset.assetCode, asset.assetType, asset.brandModel].filter(Boolean).join(' · ');
            return (
              <div key={asset.id} className={`rounded-control border p-2.5 ${picked ? 'border-indigo-300' : 'border-[var(--border-primary)]'}`}>
                <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--text-primary)]">
                  <input type="checkbox" checked={Boolean(picked)} onChange={() => toggle(asset.id)} className="h-4 w-4 shrink-0" />
                  {name}
                </label>
                {picked && draft.kind === 'RETURN' && (
                  <div className="mt-2 grid gap-2 pl-6 sm:grid-cols-[auto_1fr] sm:items-center">
                    <div className="flex gap-3" role="radiogroup" aria-label={`${asset.assetCode} condition`}>
                      {(['GOOD', 'DAMAGED'] as const).map((condition) => (
                        <label key={condition} className="flex cursor-pointer items-center gap-1.5 text-sm text-[var(--text-secondary)]">
                          <input type="radio" name={id(`condition-${asset.id}`)} checked={picked.condition === condition} onChange={() => setPick(asset.id, { condition })} className="h-4 w-4 shrink-0" />
                          {condition === 'GOOD' ? 'Good' : 'Damaged'}
                        </label>
                      ))}
                    </div>
                    <input aria-label={`${asset.assetCode} note`} value={picked.note ?? ''} onChange={(event) => setPick(asset.id, { note: event.target.value })} maxLength={300} placeholder="Note (optional)" className="apex-input" />
                  </div>
                )}
                {picked && draft.kind === 'REPLACE' && (
                  <input aria-label={`What is wrong with ${asset.assetCode}`} value={picked.problem ?? ''} onChange={(event) => setPick(asset.id, { problem: event.target.value })} maxLength={300} placeholder="What is wrong? *" className="apex-input mt-2" />
                )}
              </div>
            );
          })}
        </fieldset>
      )}

      {draft.kind === 'RETURN' && (
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="apex-label" htmlFor={id('return-reason')}>Reason *</label>
            <select id={id('return-reason')} value={draft.returnReason} onChange={(event) => set({ returnReason: event.target.value as AssetDraft['returnReason'], lastWorkingDay: '' })} className="apex-input">
              <option value="">Select…</option>
              {REASONS.map((reason) => <option key={reason.value} value={reason.value}>{reason.label}</option>)}
            </select>
          </div>
          {draft.returnReason === 'LEAVING' && (
            <div>
              <label className="apex-label" htmlFor={id('last-day')}>Last working day *</label>
              <input id={id('last-day')} type="date" min={today} value={draft.lastWorkingDay} onChange={(event) => set({ lastWorkingDay: event.target.value })} className="apex-input" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
