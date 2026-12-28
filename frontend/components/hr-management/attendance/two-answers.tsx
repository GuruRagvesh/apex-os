'use client';

// Import sheet: days Apex and the sheet both have data for, and they differ. A
// pop-up table with one block for each side; HR clicks the right one, or takes
// one side for the whole list, and "Apply this" saves the choices.
import { useState } from 'react';
import type { ImportRow } from '../../attendance/import-api';
import { displayStatus } from '../../attendance/import-presentation';
import type { DataChoice } from './attendance-sheet-api';
import { cx, fullDate, hm } from './attendance-ui';

export type TwoAnswerRow = ImportRow & { twoAnswers?: 'STATUS' | 'TIMES' | null; chosenBefore?: DataChoice | null };

const PAGE = 100;
const AWAY = ['ABSENT', 'LEAVE', 'LWP'];
const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }) : null);

/** What one side says: a status, and its punch times with the hours between them. */
function answer(status: string | null, punchIn: string | null, punchOut: string | null) {
  // A day can have punches and no result yet, and an earlier import can leave Apex's punches on a day it marked absent: in both, Apex's own data is the punches.
  const title = punchIn || punchOut ? (!status || AWAY.includes(status) || status === 'MISSING_PUNCH' ? 'Punched' : displayStatus(status)) : displayStatus(status);
  if (!punchIn && !punchOut) return { title, times: 'No punch times' };
  const minutes = punchIn && punchOut ? Math.round((new Date(punchOut).getTime() - new Date(punchIn).getTime()) / 60_000) : null;
  const nextDay = punchIn && punchOut && new Date(punchIn).toDateString() !== new Date(punchOut).toDateString();
  return { title, times: `${time(punchIn) ?? 'No punch in'} to ${punchOut ? `${time(punchOut)}${nextDay ? ' next day' : ''}` : 'no punch out'}${minutes !== null && minutes > 0 ? ` · ${hm(minutes)}` : ''}` };
}

function Block({ side, who, chosen, onClick, title, times }: { side: string; who: string; chosen: boolean; onClick: () => void; title: string; times: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={chosen}
      aria-label={`${side}, ${who}: ${title}, ${times}`}
      onClick={onClick}
      style={{ display: 'flex', gap: 10, alignItems: 'center', width: '100%', textAlign: 'left', font: 'inherit', cursor: 'pointer', padding: '8px 10px', borderRadius: 10, border: `2px solid ${chosen ? 'var(--accent)' : 'var(--line)'}`, background: chosen ? 'color-mix(in srgb, var(--accent) 10%, #fff)' : '#fff' }}
    >
      <span aria-hidden="true" style={{ flex: 'none', width: 16, height: 16, borderRadius: '50%', border: `${chosen ? 5 : 2}px solid ${chosen ? 'var(--accent)' : 'var(--muted)'}` }} />
      <span><b>{title}</b><small style={{ display: 'block', color: 'var(--muted)' }}>{times}</small></span>
    </button>
  );
}

export function TwoAnswers({ rows, busy, error, onApply, onBack }: { rows: TwoAnswerRow[]; busy: boolean; error?: string; onApply: (choices: Record<string, DataChoice>) => void; onBack: () => void }) {
  const [choices, setChoices] = useState<Record<string, DataChoice>>(() => Object.fromEntries(rows.filter((r) => r.chosenBefore).map((r) => [r.id, r.chosenBefore!])));
  const [only, setOnly] = useState<'ALL' | 'STATUS' | 'TIMES'>('ALL');
  const [shown, setShown] = useState(PAGE);
  const list = only === 'ALL' ? rows : rows.filter((r) => r.twoAnswers === only);
  const status = rows.filter((r) => r.twoAnswers === 'STATUS').length;
  // The sheet has the whole day, and the side chosen has no punch out: it will read as a missing punch.
  const open = rows.filter((r) => choices[r.id] === 'SYSTEM' && !r.currentPunchOut && r.proposedPunchOut).length;
  const left = rows.length - Object.keys(choices).length;
  const all = (side: DataChoice) => setChoices((now) => ({ ...now, ...Object.fromEntries(list.map((r) => [r.id, side])) }));
  const tab = (key: typeof only, text: string, count: number) => count > 0 && (
    <button type="button" className={cx('btn', only === key && 'p')} aria-pressed={only === key} onClick={() => { setOnly(key); setShown(PAGE); }}>{text} ({count})</button>
  );
  const head: React.CSSProperties = { position: 'sticky', top: 0, zIndex: 1, background: '#fff', textAlign: 'left', padding: '8px 8px 8px 0', fontSize: 12.5, borderBottom: '1px solid var(--line)' };
  const cell: React.CSSProperties = { padding: '6px 8px 6px 0', verticalAlign: 'middle' };
  return (
    <div className={cx('mdl')} role="dialog" aria-modal="true" aria-labelledby="two-answers-title" style={{ zIndex: 70 }}>
      <div className={cx('mbox')} style={{ width: 'min(900px, calc(calc(100vw / var(--apex-zoom, 1)) - 24px))' }}>
        <div className={cx('ch')}><h3 id="two-answers-title">{rows.length === 1 ? '1 day has' : `${rows.length} days have`} different data in the system and the sheet</h3></div>
        <div className={cx('bd')} style={{ paddingBottom: 0 }}>
          <p style={{ margin: '0 0 10px', color: 'var(--muted)', fontSize: 13 }}>Click the correct one for each day. The other one is not used.{rows.some((r) => r.chosenBefore) && ' Days you chose before are already selected; you can change them.'}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
            {status > 0 && status < rows.length && <>{tab('ALL', 'All', rows.length)}{tab('STATUS', 'Status differs', status)}{tab('TIMES', 'Only times differ', rows.length - status)}</>}
          </div>
        </div>
        <div style={{ maxHeight: 'calc(56vh / var(--apex-zoom, 1))', overflowY: 'auto', padding: '0 18px 10px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontSize: 13 }}>
            <thead>
              <tr>
                <th style={{ ...head, width: '26%' }}>Name</th>
                <th style={head}>System data <button type="button" className={cx('btn')} disabled={busy} style={{ marginLeft: 6 }} onClick={() => all('SYSTEM')}>Select all {list.length}</button></th>
                <th style={head}>Sheet data <button type="button" className={cx('btn')} disabled={busy} style={{ marginLeft: 6 }} onClick={() => all('SHEET')}>Select all {list.length}</button></th>
              </tr>
            </thead>
            <tbody>
              {list.slice(0, shown).map((r) => {
                const who = `${r.rawName || r.rawEmployeeId}, ${r.businessDate ? fullDate(r.businessDate.slice(0, 10)) : ''}`;
                const pick = (side: DataChoice) => setChoices((now) => ({ ...now, [r.id]: side }));
                return (
                  <tr key={r.id} role="radiogroup" aria-label={who}>
                    <td style={cell}><b>{r.rawName || r.rawEmployeeId}</b><small style={{ display: 'block', color: 'var(--muted)' }}>{r.businessDate ? fullDate(r.businessDate.slice(0, 10)) : ''}</small></td>
                    <td style={cell}><Block side="System data" who={who} chosen={choices[r.id] === 'SYSTEM'} onClick={() => pick('SYSTEM')} {...answer(r.currentStatus, r.currentPunchIn, r.currentPunchOut)} /></td>
                    <td style={cell}><Block side="Sheet data" who={who} chosen={choices[r.id] === 'SHEET'} onClick={() => pick('SHEET')} {...answer(r.proposedStatus, r.proposedPunchIn, r.proposedPunchOut)} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {list.length > shown && <button type="button" className={cx('btn')} style={{ marginTop: 8 }} onClick={() => setShown((n) => n + PAGE)}>Show more ({list.length - shown} left)</button>}
        </div>
        {open > 0 && <p role="status" style={{ margin: 0, padding: '8px 18px', fontSize: 13 }}><b>{open === 1 ? '1 day' : `${open} days`} you gave the system data {open === 1 ? 'has' : 'have'} no punch out there.</b> The sheet has one. With the system data {open === 1 ? 'it' : 'they'} will show as Missing punch.</p>}
        {error && <p role="alert" style={{ margin: 0, padding: '8px 18px', color: 'var(--alert)', fontSize: 13 }}>{error}</p>}
        <div className={cx('mfoot')}>
          <span role="status" style={{ fontSize: 13 }}>{left ? `${left} of ${rows.length} still to choose` : 'Every day is chosen'}</span>
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className={cx('btn')} disabled={busy} onClick={onBack}>Back</button>
            <button type="button" className={cx('btn', 'p')} disabled={busy || left > 0} onClick={() => onApply(choices)}>{busy ? 'Applying…' : 'Apply this'}</button>
          </span>
        </div>
      </div>
    </div>
  );
}
