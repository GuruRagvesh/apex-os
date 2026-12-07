'use client';

// "Transfer to…": hand a waiting request to another reviewer. The candidates
// and the transfer are the Attendance Console's own (review-queue forward), so
// the server decides who may receive it and locks the request to them.
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ForwardCandidate, UnifiedRequestType } from '../../attendance/review-queue-api';
import { cx } from './attendance-ui';
import { httpMessage } from '../http-error';

export interface TransferApi {
  candidates: (type: UnifiedRequestType, id: string) => Promise<{ items: ForwardCandidate[] }>;
  forward: (item: { requestType: UnifiedRequestType; id: string }, reviewerId: string, reason?: string) => Promise<unknown>;
}

export function TransferDialog({
  type,
  id,
  title,
  api,
  onClose,
  onDone,
}: {
  type: UnifiedRequestType;
  id: string;
  /** Who and what, e.g. "Asha Rao · Missing punch on 4 Nov". */
  title: string;
  api: TransferApi;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [pick, setPick] = useState('');
  const [find, setFind] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  const list = useQuery({ queryKey: ['review-queue', 'forward-candidates', type, id], queryFn: () => api.candidates(type, id), retry: false, meta: { persist: false } });
  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const q = find.trim().toLowerCase();
  const items = (list.data?.items ?? []).filter((c) => !q || c.name.toLowerCase().includes(q) || (c.department?.name ?? '').toLowerCase().includes(q));
  const chosen = list.data?.items.find((c) => c.id === pick);

  const go = async () => {
    if (!chosen) {
      setErr('Choose who should decide.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await api.forward({ requestType: type, id }, chosen.id, note.trim() || undefined);
      onDone(`Transferred to ${chosen.name}. They now decide this request.`);
    } catch (e) {
      setErr(httpMessage(e) ?? 'Could not transfer the request. Try again.');
      setBusy(false);
    }
  };

  return (
    <div className={cx('mdl')} role="dialog" aria-modal="true" aria-labelledby="att-transfer-title" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className={cx('mbox')}>
        <div className={cx('ch')}><h3 id="att-transfer-title">Transfer to…</h3></div>
        <div className={cx('bd')}>
          <p style={{ margin: '0 0 10px' }}>{title}</p>
          <label className={cx('fl')}>
            Find a reviewer
            <input ref={first} value={find} maxLength={100} onChange={(e) => setFind(e.target.value)} placeholder="Name or department" />
          </label>
          <div role="radiogroup" aria-label="Reviewer" style={{ maxHeight: 220, overflowY: 'auto', margin: '8px 0' }}>
            {list.isLoading && <p className={cx('scale')}>Loading reviewers…</p>}
            {list.isError && <p className={cx('scale')}>{httpMessage(list.error) ?? 'Could not load the reviewers.'}</p>}
            {list.data && items.length === 0 && <p className={cx('scale')}>No one else can decide this request.</p>}
            {items.map((c) => (
              <label key={c.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 2px', cursor: 'pointer' }}>
                <input type="radio" name="att-transfer" checked={pick === c.id} onChange={() => setPick(c.id)} />
                <span><b>{c.name}</b> <small style={{ color: 'var(--muted)' }}>{[c.role, c.department?.name].filter(Boolean).join(' · ')}</small></span>
              </label>
            ))}
          </div>
          <label className={cx('fl')}>
            Note (optional)
            <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why it goes to them." />
          </label>
        </div>
        <div className={cx('mfoot')}>
          <span role="alert" style={{ color: 'var(--alert)', fontSize: 12.5, fontWeight: 600 }}>{err}</span>
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className={cx('btn')} disabled={busy} onClick={onClose}>Cancel</button>
            <button type="button" className={cx('btn', 'p')} disabled={busy} onClick={go}>{busy ? 'Saving…' : 'Transfer'}</button>
          </span>
        </div>
      </div>
    </div>
  );
}
