'use client';

// Import sheet: days whose status says one thing and the note or the punches
// another ("Absent" with "work from home"). HR says what each day was. Apex
// never decides from a note, and a day left alone is imported as the sheet has it.
import { useState } from 'react';
import { Select } from '@apex/shared-ui';
import type { DayChoice, DayToDecide } from './attendance-sheet-api';
import { cx, fullDate } from './attendance-ui';

export const CHOICE_LABEL: Record<DayChoice, string> = {
  PRESENT: 'Present',
  HALF_DAY: 'Half day',
  ABSENT: 'Absent',
  LEAVE: 'Leave',
  'LEAVE:CASUAL': 'Casual leave',
  'LEAVE:SICK': 'Sick leave',
  'LEAVE:EMERGENCY': 'Emergency leave',
  'LEAVE:COMP_OFF': 'Comp-off',
  LWP: 'Leave without pay',
};
const CHOICES = Object.keys(CHOICE_LABEL) as DayChoice[];
const PAGE = 100;
const cell: React.CSSProperties = { padding: '5px 8px 5px 0', verticalAlign: 'middle', borderTop: '1px solid var(--line)' };

export function DaysToDecide({ days, chosen, onChoose }: { days: DayToDecide[]; chosen: Record<string, DayChoice>; onChoose: (rows: number[], choice: DayChoice | null) => void }) {
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [shown, setShown] = useState(PAGE);
  // A new reading of the sheet can take a day off the list.
  const picked = days.filter((d) => ticked.has(d.row)).map((d) => d.row);
  const toggle = (row: number) => setTicked((now) => {
    const next = new Set(now);
    if (!next.delete(row)) next.add(row);
    return next;
  });
  return (
    <>
      <p style={{ margin: '0 0 8px', color: 'var(--muted)' }}>The status does not fit the note or the punch times. Say what each day was. Days you leave are imported as the sheet has them.</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <input type="checkbox" checked={picked.length === days.length} onChange={(e) => setTicked(new Set(e.target.checked ? days.map((d) => d.row) : []))} />
          All {days.length}
        </label>
        {picked.length > 0 && (
          <Select aria-label="Set the ticked days to" value="" onChange={(e) => { if (!e.target.value) return; onChoose(picked, e.target.value === 'KEEP' ? null : (e.target.value as DayChoice)); setTicked(new Set()); }}>
            <option value="">{`Set ${picked.length} ticked to…`}</option>
            <option value="KEEP">As in the sheet</option>
            {CHOICES.map((c) => <option key={c} value={c}>{CHOICE_LABEL[c]}</option>)}
          </Select>
        )}
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <tbody>
          {days.slice(0, shown).map((d) => (
            <tr key={d.row}>
              <td style={{ ...cell, width: 26 }}><input type="checkbox" aria-label={`Tick ${d.person}, ${fullDate(d.date)}`} checked={ticked.has(d.row)} onChange={() => toggle(d.row)} /></td>
              <td style={cell}><b>{d.person}</b><small style={{ display: 'block', color: 'var(--muted)' }}>{fullDate(d.date)}</small></td>
              <td style={cell}>{d.sheetStatus}<small style={{ display: 'block', color: 'var(--muted)' }}>{[d.note, d.punches && `Punches ${d.punches}`].filter(Boolean).join(' · ')}</small></td>
              <td style={{ ...cell, width: 190 }}>
                <Select aria-label={`${d.person}, ${fullDate(d.date)} was`} value={chosen[String(d.row)] ?? ''} onChange={(e) => onChoose([d.row], (e.target.value || null) as DayChoice | null)}>
                  <option value="">As in the sheet</option>
                  {CHOICES.map((c) => <option key={c} value={c}>{CHOICE_LABEL[c]}</option>)}
                </Select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {days.length > shown && <button type="button" className={cx('btn')} style={{ marginTop: 8 }} onClick={() => setShown((n) => n + PAGE)}>Show more ({days.length - shown} left)</button>}
    </>
  );
}
