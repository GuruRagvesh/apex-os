'use client';

// Leave balances: what was there before. Earlier imports lists the balance
// sheets imported so far, inside the import window; an Admin / Super Admin can
// undo one (each person it changed gets their earlier balance back, or the
// leave policy). Person history is one person's balance and every earlier
// value, in an information window: × or a click outside closes it.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { cx, fullDate } from './attendance-ui';
import { companyDay, companyTime, daysText, failText, fyLabel, leaveBalanceKeys, leaveBalancesApi, type BalanceHistoryEntry, type BalanceImportEntry } from './leave-balances-api';

const when = (iso: string) => `${fullDate(companyDay(iso))}, ${companyTime(iso)}`;

function Shell({ id, title, width, onClose, children }: { id: string; title: string; width: number; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className={cx('mdl')} role="dialog" aria-modal="true" aria-labelledby={id} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cx('mbox')} style={{ width: `min(${width}px, calc(calc(100vw / var(--apex-zoom, 1)) - 24px))` }}>
        <div className={cx('ch')} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 id={id}>{title}</h3>
          <button type="button" className={cx('ib')} aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className={cx('bd')} style={{ maxHeight: 'calc(70vh / var(--apex-zoom, 1))', overflowY: 'auto' }}>{children}</div>
      </div>
    </div>
  );
}

const muted = { color: 'var(--muted)' } as const;

function ImportRow({ x, canUndo, onUndone }: { x: BalanceImportEntry; canUndo: boolean; onUndone: (msg: string) => void }) {
  const client = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const undo = async () => {
    setBusy(true);
    setErr('');
    try {
      const res = await leaveBalancesApi.undo(x.id);
      await client.invalidateQueries({ queryKey: leaveBalanceKeys.all });
      setAsking(false);
      onUndone(`Import undone: ${res.restored} ${res.restored === 1 ? 'balance' : 'balances'} put back${res.skipped ? `, ${res.skipped} changed since kept` : ''}`);
    } catch (e) {
      setErr(failText(e, 'The import could not be undone. Nothing was changed.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li style={{ borderTop: '1px solid var(--line)', padding: '10px 0', fontSize: 13 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'start' }}>
        <span style={{ minWidth: 0 }}>
          <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.fileName}</b>
          <span style={muted}>{x.year ? `${fyLabel(x.year)} · ` : ''}{when(x.at)} · {x.by}</span>
          <span style={{ display: 'block' }}>
            {x.changed} updated · {x.same} already the same{x.kept ? ` · ${x.kept} kept the system data` : ''}{x.problems ? ` · ${x.problems} not saved` : ''}
            {x.saves === 'LEFT_ON_DATE' && x.asOfDate ? <span style={muted}> · days left on {fullDate(x.asOfDate)}</span> : null}
          </span>
          {x.undone && <span style={{ display: 'block', color: 'var(--alert)' }}>Undone {when(x.undone.at)} by {x.undone.by}{x.undone.skipped ? ` · ${x.undone.skipped} kept (changed since)` : ''}</span>}
        </span>
        {canUndo && !x.undone && x.changed > 0 && !asking && <button type="button" className={cx('btn')} onClick={() => setAsking(true)}>Undo</button>}
      </div>
      {asking && (
        <div role="alert" style={{ border: '1px solid var(--alert)', borderRadius: 10, padding: '8px 10px', marginTop: 8 }}>
          <b>Undo this import?</b> The {x.changed} {x.changed === 1 ? 'person' : 'people'} it updated get their earlier balance back. Anyone changed since keeps the later value.
          {err && <span style={{ display: 'block', color: 'var(--alert)', marginTop: 4 }}>{err}</span>}
          <span style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
            <button type="button" className={cx('btn')} disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
            <button type="button" className={cx('btn', 'p', 'red')} disabled={busy} onClick={() => void undo()}>{busy ? 'Undoing…' : 'Undo import'}</button>
          </span>
        </div>
      )}
    </li>
  );
}

/** Balance sheets already imported, with a way back: in the import window until a file is picked, as for attendance. */
export function EarlierBalanceImports({ onUndone }: { onUndone: (msg: string) => void }) {
  const q = useQuery({ queryKey: leaveBalanceKeys.imports(), queryFn: leaveBalancesApi.imports, retry: false, meta: { persist: false } });
  if (q.isError) return <p role="alert" style={{ ...muted, margin: '10px 0 0', fontSize: 13 }}>{failText(q.error, 'Earlier imports could not be loaded.')}</p>;
  const made = q.data?.imports ?? [];
  if (!made.length) return null;
  return (
    <details style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '8px 12px', marginTop: 10 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 13 }}>Earlier imports ({made.length})</summary>
      <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, maxHeight: 260, overflowY: 'auto' }}>{made.map((x) => <ImportRow key={x.id} x={x} canUndo={!!q.data?.can.undo} onUndone={onUndone} />)}</ul>
    </details>
  );
}

const valueText = (h: BalanceHistoryEntry) => (h.kind === 'LEFT_ON_DATE' && h.asOfDate ? `${daysText(h.days)} left on ${fullDate(h.asOfDate)}` : `${daysText(h.days)} for the year`);

export function PersonHistoryDialog({ userId, name, year, label, onClose }: { userId: string; name: string; year: number; label: string; onClose: () => void }) {
  const q = useQuery({ queryKey: leaveBalanceKeys.history(userId, year), queryFn: () => leaveBalancesApi.history(userId, year), retry: false, meta: { persist: false } });
  return (
    <Shell id="lb-history-title" title={`${name} · ${label}`} width={520} onClose={onClose}>
      {q.isError ? <p role="alert">{failText(q.error, 'The history could not be loaded.')}</p>
        : !q.data ? <p style={muted}>Loading…</p>
        : q.data.entries.length === 0 ? <p style={muted}>The leave policy's days. Never changed.</p>
        : (
          <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {q.data.entries.map((h, i) => (
              <li key={i} style={{ borderTop: i ? '1px solid var(--line)' : undefined, padding: '9px 0', fontSize: 13 }}>
                <b>{valueText(h)}</b>{h.now && <span style={{ marginLeft: 6, fontSize: 12, fontWeight: 700, color: 'var(--accent)' }}>Now</span>}
                <span style={{ display: 'block', ...muted }}>{h.source === 'SHEET' ? 'Sheet import' : 'Edited'} · {when(h.at)}{h.by ? ` · ${h.by}` : ''}</span>
                {h.note && h.source === 'MANUAL' && <span style={{ display: 'block' }}>{h.note}</span>}
              </li>
            ))}
            <li style={{ borderTop: '1px solid var(--line)', padding: '9px 0', fontSize: 13, ...muted }}>Before that: the leave policy's days</li>
          </ol>
        )}
    </Shell>
  );
}
