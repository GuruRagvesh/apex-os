'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import toast from 'react-hot-toast';
import { httpMessage } from '../../../../../components/hr-management/http-error';
import { BTN, FIELD_LABEL, OUTLINE, Popup, PRIMARY } from './asset-ui';

type Held = { id: string; assetCode: string; assetType: string | null; brandModel: string | null; onForm?: string | null; inRepair?: boolean };
type TicketItem = { assetId?: string; assetCode?: string; assetType: string | null };
const label = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join(' · ');

/** One asset to pick: the whole row is the button. */
function Row({ name, checked, onPick, text, note }: { name: string; checked: boolean; onPick: () => void; text: string; note?: string }) {
  return (
    <label className={`flex cursor-pointer items-center gap-2.5 rounded-[12px] border px-3 py-2.5 text-[14px] text-[var(--text-primary)] ${checked ? 'border-[var(--accent)] bg-[var(--accent-subtle)]' : 'border-[var(--border-primary)] hover:bg-[var(--bg-tertiary)]'}`}>
      <input type="radio" name={name} checked={checked} onChange={onPick} className="h-[18px] w-[18px] shrink-0 accent-[var(--accent)]" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{text}{note && <span className="block text-[12px] leading-4 text-[var(--accent-text)]">{note}</span>}</span>
    </label>
  );
}

/** The employee picks another of their assets on their own ticket: once, then only a new ticket will do. */
export function ChangeAssetDialog({ requestId, kind, items, approved, onClose, onDone }: {
  requestId: string; kind: string; items: TicketItem[]; /** HR already approved the asset it has now. */ approved: boolean; onClose: () => void; onDone: () => void;
}) {
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const mine = useQuery({ queryKey: ['asset-ticket', 'held'], queryFn: () => r<{ held: Held[] }>(api.get('/asset-tickets/options')), staleTime: 0, meta: { persist: false } });

  const onTicket = new Set(items.map((item) => item.assetId));
  // On an open form (being returned, repaired or given away) or in repair: not theirs to pick now.
  const free = (mine.data?.held ?? []).filter((asset) => !onTicket.has(asset.id) && !asset.inRepair && (kind === 'LOST' || !asset.onForm));
  const own = items.filter((item) => item.assetId);
  const [chosen, setFrom] = useState<string | null>(null);
  // One asset on the ticket: nothing to choose first.
  const from = chosen ?? (own.length === 1 ? own[0].assetId! : null);
  const codeOf = (id: string) => free.find((asset) => asset.id === id)?.assetCode ?? 'another asset';
  const changes = Object.entries(picked).map(([from, to]) => ({ from, to }));

  const save = async () => {
    if (!changes.length) return setError('Pick another asset first.');
    if (new Set(changes.map((change) => change.to)).size !== changes.length) return setError('You picked the same asset twice.');
    setError('');
    setBusy(true);
    try {
      await r(api.post(`/asset-tickets/${encodeURIComponent(requestId)}/change-asset`, { changes }));
      toast.success(approved ? 'Asset changed. HR will approve it again.' : 'Asset changed. HR has been told.');
      onDone();
    } catch (failure) {
      setError(httpMessage(failure) ?? 'Could not change the asset. Try again.');
      setBusy(false);
    }
  };

  return (
    <Popup titleId="change-asset-title" title="Change asset" onClose={onClose}
      footer={<>
        <button type="button" onClick={onClose} className={`${BTN} ${OUTLINE}`}>Cancel</button>
        <button type="button" disabled={busy || !free.length} onClick={() => void save()} className={`${BTN} ${PRIMARY}`}>{busy ? 'Saving…' : 'Change asset'}</button>
      </>}>
      <p className="text-[14px] text-[var(--text-primary)]">You can do this only once on this ticket.{approved ? ' HR will need to approve it again.' : ''}</p>
      {mine.isLoading ? <p className="text-[14px] text-[var(--text-secondary)]">Loading…</p>
        : mine.isError ? <p role="alert" className="text-[14px] text-[var(--danger-text)]">Could not load your assets. Close this and try again.</p>
        : !free.length ? <p className="text-[14px] text-[var(--text-secondary)]">You have no other asset to pick.</p>
        : <>
          {own.length > 1 && (
            <fieldset className="grid gap-2">
              <legend className={`${FIELD_LABEL} mb-1.5`}>Which one to change</legend>
              {own.map((item) => (
                <Row key={item.assetId} name="change-from" checked={from === item.assetId} onPick={() => setFrom(item.assetId!)}
                  text={label(item.assetCode, item.assetType)} note={picked[item.assetId!] ? `Change to ${codeOf(picked[item.assetId!])}` : undefined} />
              ))}
            </fieldset>
          )}
          {from && (
            <fieldset className="grid gap-2">
              <legend className={`${FIELD_LABEL} mb-1.5 [overflow-wrap:anywhere]`}>Instead of {label(...(own.filter((item) => item.assetId === from).flatMap((item) => [item.assetCode, item.assetType])))}</legend>
              {free.map((asset) => (
                <Row key={asset.id} name="change-to" checked={picked[from] === asset.id} onPick={() => { setPicked((now) => ({ ...now, [from]: asset.id })); setError(''); }}
                  text={label(asset.assetCode, asset.assetType, asset.brandModel)} />
              ))}
            </fieldset>
          )}
        </>}
      {error && <p role="alert" className="text-[14px] text-[var(--danger-text)]">{error}</p>}
    </Popup>
  );
}
