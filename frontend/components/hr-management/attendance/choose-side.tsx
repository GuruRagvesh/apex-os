'use client';

// Import windows: rows Apex and the sheet both have data for, and they differ. A
// pop-up table with one block for each side; HR clicks the right one, or takes
// one side for the whole list, and "Apply this" hands the choices back. Used by
// the attendance sheet (two-answers.tsx) and the leave balance sheet.
import { useState, type CSSProperties, type ReactNode } from 'react';
import type { DataChoice } from './attendance-sheet-api';
import { cx } from './attendance-ui';

const PAGE = 100;

export interface SideRow {
  id: string;
  name: string;
  /** Second line under the name: the day, or the Employee ID. */
  detail: string;
  system: { title: string; note: string };
  sheet: { title: string; note: string };
  /** Which filter button shows this row, when there are filters. */
  group?: string;
  chosenBefore?: DataChoice | null;
}

function Block({ side, who, chosen, onClick, title, note }: { side: string; who: string; chosen: boolean; onClick: () => void; title: string; note: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={chosen}
      aria-label={`${side}, ${who}: ${title}, ${note}`}
      onClick={onClick}
      style={{ display: 'flex', gap: 10, alignItems: 'center', width: '100%', textAlign: 'left', font: 'inherit', cursor: 'pointer', padding: '8px 10px', borderRadius: 10, border: `2px solid ${chosen ? 'var(--accent)' : 'var(--line)'}`, background: chosen ? 'color-mix(in srgb, var(--accent) 10%, #fff)' : '#fff' }}
    >
      <span aria-hidden="true" style={{ flex: 'none', width: 16, height: 16, borderRadius: '50%', border: `${chosen ? 5 : 2}px solid ${chosen ? 'var(--accent)' : 'var(--muted)'}` }} />
      <span><b>{title}</b><small style={{ display: 'block', color: 'var(--muted)' }}>{note}</small></span>
    </button>
  );
}

export function ChooseSide({ title, hint, allChosen, groups = [], rows, warning, busy, error, onApply, onBack }: {
  title: string;
  hint: string;
  /** Said in the foot once no row is left to choose. */
  allChosen: string;
  /** Filter buttons, shown when rows fall in more than one group. */
  groups?: Array<{ key: string; label: string }>;
  rows: SideRow[];
  warning?: (choices: Record<string, DataChoice>) => ReactNode;
  busy: boolean;
  error?: string;
  onApply: (choices: Record<string, DataChoice>) => void;
  onBack: () => void;
}) {
  const [choices, setChoices] = useState<Record<string, DataChoice>>(() => Object.fromEntries(rows.filter((r) => r.chosenBefore).map((r) => [r.id, r.chosenBefore!])));
  const [only, setOnly] = useState('');
  const [shown, setShown] = useState(PAGE);
  const used = groups.filter((g) => rows.some((r) => r.group === g.key));
  const list = only ? rows.filter((r) => r.group === only) : rows;
  const left = rows.length - Object.keys(choices).length;
  const note = warning?.(choices);
  const all = (side: DataChoice) => setChoices((now) => ({ ...now, ...Object.fromEntries(list.map((r) => [r.id, side])) }));
  const tab = (key: string, text: string, count: number) => (
    <button key={key} type="button" className={cx('btn', only === key && 'p')} aria-pressed={only === key} onClick={() => { setOnly(key); setShown(PAGE); }}>{text} ({count})</button>
  );
  const head: CSSProperties = { position: 'sticky', top: 0, zIndex: 1, background: '#fff', textAlign: 'left', padding: '8px 8px 8px 0', fontSize: 12.5, borderBottom: '1px solid var(--line)' };
  const cell: CSSProperties = { padding: '6px 8px 6px 0', verticalAlign: 'middle' };
  return (
    <div className={cx('mdl')} role="dialog" aria-modal="true" aria-labelledby="choose-side-title" style={{ zIndex: 70 }}>
      <div className={cx('mbox')} style={{ width: 'min(900px, calc(calc(100vw / var(--apex-zoom, 1)) - 24px))' }}>
        <div className={cx('ch')}><h3 id="choose-side-title">{title}</h3></div>
        <div className={cx('bd')} style={{ paddingBottom: 0 }}>
          <p style={{ margin: '0 0 10px', color: 'var(--muted)', fontSize: 13 }}>{hint}</p>
          {used.length > 1 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
              {tab('', 'All', rows.length)}
              {used.map((g) => tab(g.key, g.label, rows.filter((r) => r.group === g.key).length))}
            </div>
          )}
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
                const who = `${r.name}, ${r.detail}`;
                const pick = (side: DataChoice) => setChoices((now) => ({ ...now, [r.id]: side }));
                return (
                  <tr key={r.id} role="radiogroup" aria-label={who}>
                    <td style={cell}><b>{r.name}</b><small style={{ display: 'block', color: 'var(--muted)' }}>{r.detail}</small></td>
                    <td style={cell}><Block side="System data" who={who} chosen={choices[r.id] === 'SYSTEM'} onClick={() => pick('SYSTEM')} {...r.system} /></td>
                    <td style={cell}><Block side="Sheet data" who={who} chosen={choices[r.id] === 'SHEET'} onClick={() => pick('SHEET')} {...r.sheet} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {list.length > shown && <button type="button" className={cx('btn')} style={{ marginTop: 8 }} onClick={() => setShown((n) => n + PAGE)}>Show more ({list.length - shown} left)</button>}
        </div>
        {note && <p role="status" style={{ margin: 0, padding: '8px 18px', fontSize: 13 }}>{note}</p>}
        {error && <p role="alert" style={{ margin: 0, padding: '8px 18px', color: 'var(--alert)', fontSize: 13 }}>{error}</p>}
        <div className={cx('mfoot')}>
          <span role="status" style={{ fontSize: 13 }}>{left ? `${left} of ${rows.length} still to choose` : allChosen}</span>
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className={cx('btn')} disabled={busy} onClick={onBack}>Back</button>
            <button type="button" className={cx('btn', 'p')} disabled={busy || left > 0} onClick={() => onApply(choices)}>{busy ? 'Applying…' : 'Apply this'}</button>
          </span>
        </div>
      </div>
    </div>
  );
}
