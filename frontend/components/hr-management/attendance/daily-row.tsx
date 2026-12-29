'use client';

// One person on the Daily register (owner, 29 Dec 2026). A single click on a
// time opens the pop-up of the day; a double click on the status or a time
// turns the row into boxes to type in, and the Action column then shows Save.
// Times that are not changed stay as they are stored; punches are never removed.
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check, Eye, Pencil, Trash2, X } from 'lucide-react';
import type { DailyRegisterData } from './attendance-types';
import { DASH, cx, hm, initials } from './attendance-ui';
import { failText } from './leave-balances-api';
import { DAY_CHOICES, WORKED, type EditTarget } from './register-edit';
import { registerEditApi, type DayChoice } from './register-edit-api';
import { NumberButton, RowMenu } from './row-menu';

type Row = DailyRegisterData['rows'][number];
type Field = 'status' | 'in' | 'out';

export function DailyRow({ row: r, date, status, statusText, onPick, onEdit, onSaved }: {
  row: Row;
  date: string;
  /** The status as the register shows it. */
  status: ReactNode;
  statusText: string;
  onPick?: (row: Row) => void;
  /** HR and admins. */
  onEdit?: (target: EditTarget) => void;
  /** Shows the message and reads the registers again. */
  onSaved?: (msg: string) => void | Promise<void>;
}) {
  /** The box the cursor starts in; null while the row is not being changed. */
  const [focus, setFocus] = useState<Field | null>(null);
  const [choice, setChoice] = useState<DayChoice | ''>('');
  const [times, setTimes] = useState<{ in?: string; out?: string }>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const was = { in: r.firstIn ?? '', out: r.lastOut ?? '' };
  const editing = focus !== null;
  const changed = (['in', 'out'] as const).filter((k) => times[k] !== undefined && times[k] !== was[k]);
  const removed = changed.some((k) => !times[k]);
  // New times alone mean a day worked: the rules then decide late, half day or a cut.
  const to: DayChoice | '' = choice || (changed.length ? 'PRESENT' : '');
  const timed = !choice || WORKED.includes(choice);

  const start = (f: Field) => {
    if (!onEdit || busy || editing) return;
    setErr('');
    setFocus(f);
  };
  const stop = () => {
    setFocus(null);
    setChoice('');
    setTimes({});
    setErr('');
  };
  const save = async () => {
    if (busy || !to) return;
    if (timed && removed) return setErr('A time can be changed here, not removed. To clear the day, use Delete in the menu.');
    setBusy(true);
    setErr('');
    try {
      await registerEditApi.change(r.personId, { dates: [date], to, ...(timed ? Object.fromEntries(changed.map((k) => [k, times[k]])) : {}), reason: 'Changed in the register' });
      await onSaved?.(`${r.name}: the day is saved`);
      stop();
    } catch (e) {
      setErr(failText(e, 'The change could not be saved. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); void save(); }
    if (e.key === 'Escape' && !busy) { e.stopPropagation(); stop(); }
  };
  const target = (startAt: EditTarget['start']): EditTarget => ({ userId: r.personId, name: r.name, month: date.slice(0, 7), date, start: startAt });
  const open = (what: string, shown: ReactNode) => <NumberButton double label={`${r.name}: ${what}`} onClick={onEdit && (() => onEdit(target('view')))}>{shown}</NumberButton>;
  const time = (k: 'in' | 'out', what: string, shown: ReactNode) => (editing && timed ? (
    <input
      type="time"
      className={cx('cellIn', 'time')}
      aria-label={`${r.name}: ${what}`}
      value={times[k] ?? was[k]}
      disabled={busy}
      autoFocus={focus === k}
      onChange={(e) => { setErr(''); setTimes({ ...times, [k]: e.target.value }); }}
      onKeyDown={keys}
    />
  ) : open(what, shown));
  // A day off in the company calendar can only become a day worked.
  const choices = DAY_CHOICES.filter(([k]) => r.status !== 'off' || k === 'PRESENT');
  const dbl = (f: Field) => (onEdit && !editing ? { onDoubleClick: () => start(f) } : {});

  return (
    <>
      <tr className={cx(editing && 'editing')}>
        <td>
          <div className={cx('who')}>
            <i>{initials(r.name)}</i>
            <span>{onPick ? <button type="button" className={cx('lnk')} onClick={() => onPick(r)} aria-label={`Open ${r.name}'s day`}><b>{r.name}</b></button> : <b>{r.name}</b>}<small>{r.employeeCode ?? DASH}{r.left ? ' · Left' : ''}</small></span>
          </div>
        </td>
        <td>{r.department}</td>
        <td className={cx('num')}>{r.shift ?? DASH}</td>
        <td className={cx(onEdit && 'dblN')} title={onEdit && !editing ? 'Double-click to change' : undefined} {...dbl('status')}>
          {editing ? (
            <RowMenu
              label={`${r.name}: status`}
              text={DAY_CHOICES.find(([k]) => k === choice)?.[1] ?? statusText}
              actions={choices.map(([k, l]) => ({ label: l, icon: <Check size={14} aria-hidden="true" style={{ visibility: k === choice ? 'visible' : 'hidden' }} />, onClick: () => { setErr(''); setChoice(k); } }))}
            />
          ) : status}
        </td>
        <td className={cx('n')} {...dbl('in')}>{time('in', 'first in', r.firstIn ?? DASH)}</td>
        <td className={cx('n')} {...dbl('out')}>{time('out', 'last out', r.lastOut ?? (r.stillIn ? 'Still in' : DASH))}</td>
        <td className={cx('n')} {...dbl('in')}>{r.sessions.length || DASH}</td>
        <td className={cx('num')} style={{ whiteSpace: 'nowrap' }} {...dbl('in')}>
          {r.sessions.length ? r.sessions.map((x, i) => <span key={i} className={cx('ss')}>{x.start}–{x.end ?? '…'}</span>) : DASH}
        </td>
        <td className={cx('n')} {...dbl('out')}>{open('hours worked', r.workedMinutes ? hm(r.workedMinutes) : DASH)}</td>
        <td>{r.status === 'off' ? '' : r.note}</td>
        {onEdit && (
          <td className={cx('actC')}>
            {editing ? (
              <span className={cx('rowSave')}>
                <button type="button" className={cx('btn', 'p')} aria-label={`Save ${r.name}`} disabled={busy || !to} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
                <button type="button" className={cx('dots')} aria-label={`Cancel the change for ${r.name}`} title="Cancel" disabled={busy} onClick={stop}><X size={16} aria-hidden="true" /></button>
              </span>
            ) : (
              <RowMenu
                label={`Actions for ${r.name}`}
                actions={[
                  { label: 'Edit', icon: <Pencil size={15} aria-hidden="true" />, onClick: () => onEdit(target('edit')) },
                  ...(onPick ? [{ label: 'Open the day', icon: <Eye size={15} aria-hidden="true" />, onClick: () => onPick(r) }] : []),
                  { label: 'Delete', icon: <Trash2 size={15} aria-hidden="true" />, danger: true, onClick: () => onEdit(target('delete')) },
                ]}
              />
            )}
          </td>
        )}
      </tr>
      {err && <tr><td colSpan={11} className={cx('rowErr')}><span role="alert">{err}</span></td></tr>}
    </>
  );
}
