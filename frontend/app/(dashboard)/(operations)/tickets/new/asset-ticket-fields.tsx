'use client';

import { useQuery } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import { Minus, Plus, X } from 'lucide-react';
import { Select } from '@apex/shared-ui';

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

// Look (DESIGN.md): 40px fields with 12px corners, 12px grey labels, segmented
// toggle only as wide as its options, round chips.
const LABEL = 'mb-1.5 block text-[12px] font-bold leading-4 text-[var(--text-secondary)]';
const INPUT = 'apex-input h-10 !rounded-[12px] !border-[var(--border-primary)] !bg-[var(--surface-card)] text-[14px] focus:!border-[var(--accent)]';
const SEG = 'inline-flex w-max max-w-full flex-wrap gap-0.5 rounded-[12px] border border-[var(--border-primary)] bg-[var(--bg-tertiary)] p-[3px]';
const segOpt = (on: boolean) => `inline-flex h-8 items-center whitespace-nowrap rounded-[10px] px-3 text-[14px] font-semibold transition-colors ${on ? 'bg-[var(--surface-card)] text-[var(--accent)] shadow-[0_1px_2px_rgba(0,11,43,.08)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`;
const CHIP = 'inline-flex h-8 max-w-full items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-colors';
const MINI = 'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--border-primary)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--accent)]';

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
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className={SEG} role="radiogroup" aria-label="Asset request type">
          {KINDS.map((kind) => (
            <button key={kind.value} type="button" role="radio" aria-checked={draft.kind === kind.value}
              onClick={() => draft.kind !== kind.value && onChange({ ...emptyAssetDraft(), kind: kind.value })}
              className={segOpt(draft.kind === kind.value)}>
              {kind.label}
            </button>
          ))}
        </div>
        {options?.handlerName && <span className="min-w-0 break-words text-[12px] leading-4 text-[var(--text-secondary)]">To HR: {options.handlerName}</span>}
      </div>

      {loading ? <div className="h-20 animate-pulse rounded-[14px] bg-[var(--bg-tertiary)]" /> : draft.kind === 'NEW' ? (
        <fieldset className="min-w-0">
          <legend className={LABEL}>Assets needed *</legend>
          <div className="flex flex-wrap gap-2">
            {(options?.types ?? []).map((type) => {
              const picked = draft.picks[type];
              return picked ? (
                <span key={type} className={`${CHIP} border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent)]`}>
                  <span className="min-w-0 truncate">{type}</span>
                  <button type="button" aria-label={`Fewer ${type}`} onClick={() => setPick(type, { quantity: Math.max(1, (picked.quantity ?? 1) - 1) })} className={MINI}><Minus size={12} strokeWidth={1.8} /></button>
                  <span className="min-w-4 text-center text-[12px] font-bold" aria-label={`${type} quantity`}>{picked.quantity ?? 1}</span>
                  <button type="button" aria-label={`More ${type}`} onClick={() => setPick(type, { quantity: Math.min(10, (picked.quantity ?? 1) + 1) })} className={MINI}><Plus size={12} strokeWidth={1.8} /></button>
                  <button type="button" aria-label={`Remove ${type}`} onClick={() => toggle(type)} className={MINI}><X size={12} strokeWidth={1.8} /></button>
                </span>
              ) : (
                <button key={type} type="button" onClick={() => toggle(type)} className={`${CHIP} border-[var(--border-primary)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--accent)]`}>{type}</button>
              );
            })}
          </div>
        </fieldset>
      ) : (
        <fieldset className="min-w-0 space-y-2">
          <legend className={LABEL}>{draft.kind === 'RETURN' ? 'Assets to return *' : 'Assets to replace *'}</legend>
          {!held.length ? <p className="text-[14px] text-[var(--text-secondary)]">No assets are assigned to you in Apex.</p> : held.map((asset) => {
            const picked = draft.picks[asset.id];
            const name = [asset.assetCode, asset.assetType, asset.brandModel].filter(Boolean).join(' · ');
            return (
              <div key={asset.id} className={`min-w-0 rounded-[14px] border bg-[var(--surface-card)] px-3.5 py-3 ${picked ? 'border-[var(--accent)]' : 'border-[var(--border-primary)]'}`}>
                <label className="flex min-w-0 cursor-pointer items-center gap-2 text-[14px] font-semibold text-[var(--text-primary)]">
                  <input type="checkbox" checked={Boolean(picked)} onChange={() => toggle(asset.id)} className="h-[18px] w-[18px] shrink-0 accent-[var(--accent)]" />
                  <span className="min-w-0 break-words">{name}</span>
                </label>
                {picked && draft.kind === 'RETURN' && (
                  <div className="mt-2.5 grid gap-2 sm:grid-cols-[auto_1fr] sm:items-center sm:pl-[26px]">
                    <div className="flex flex-wrap gap-4" role="radiogroup" aria-label={`${asset.assetCode} condition`}>
                      {(['GOOD', 'DAMAGED'] as const).map((condition) => (
                        <label key={condition} className="flex cursor-pointer items-center gap-2 text-[14px] text-[var(--text-primary)]">
                          <input type="radio" name={id(`condition-${asset.id}`)} checked={picked.condition === condition} onChange={() => setPick(asset.id, { condition })} className="h-[18px] w-[18px] shrink-0 accent-[var(--accent)]" />
                          {condition === 'GOOD' ? 'Good' : 'Damaged'}
                        </label>
                      ))}
                    </div>
                    <input aria-label={`${asset.assetCode} note`} value={picked.note ?? ''} onChange={(event) => setPick(asset.id, { note: event.target.value })} maxLength={300} placeholder="Note (optional)" className={INPUT} />
                  </div>
                )}
                {picked && draft.kind === 'REPLACE' && (
                  <input aria-label={`What is wrong with ${asset.assetCode}`} value={picked.problem ?? ''} onChange={(event) => setPick(asset.id, { problem: event.target.value })} maxLength={300} placeholder="What is wrong? *" className={`${INPUT} mt-2.5`} />
                )}
              </div>
            );
          })}
        </fieldset>
      )}

      {draft.kind === 'RETURN' && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="min-w-0">
            <label className={LABEL} htmlFor={id('return-reason')}>Reason *</label>
            <Select id={id('return-reason')} value={draft.returnReason} onChange={(event) => set({ returnReason: event.target.value as AssetDraft['returnReason'], lastWorkingDay: '' })} className="w-full" triggerClassName={INPUT}>
              <option value="">Select…</option>
              {REASONS.map((reason) => <option key={reason.value} value={reason.value}>{reason.label}</option>)}
            </Select>
          </div>
          {draft.returnReason === 'LEAVING' && (
            <div className="min-w-0">
              <label className={LABEL} htmlFor={id('last-day')}>Last working day *</label>
              <input id={id('last-day')} type="date" min={today} value={draft.lastWorkingDay} onChange={(event) => set({ lastWorkingDay: event.target.value })} className={INPUT} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
