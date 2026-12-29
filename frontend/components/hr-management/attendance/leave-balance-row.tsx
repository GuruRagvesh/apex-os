'use client';

// One person on Leave balances (owner, 29 Dec 2026). A double click on a number
// or the joined date makes it a box to type in; the Action column then shows
// Save. Given less Used is the Balance, so the row shows the number that follows
// while HR types. The server checks who may change what, and keeps each change
// in the leave record.
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { History, Pencil, Trash2, X } from 'lucide-react';
import { cx, fullDate } from './attendance-ui';
import { RowMenu } from './row-menu';
import { registerEditApi } from './register-edit-api';
import { daysText, failText, leaveBalancesApi, type LeaveBalanceLine } from './leave-balances-api';

type Num = 'given' | 'used' | 'left' | 'salary';
type Field = Num | 'joined';
const NAME: Record<Field, string> = { joined: 'Joined Date', given: 'Given', used: 'Used', left: 'Balance', salary: 'Salary Cut' };
const round = (n: number) => String(Math.round(n * 100) / 100 || 0);
const DAYS = /^\d{1,3}(\.\d{1,2})?$/;

export interface Waiting { count: number; days: number }

export function LeaveBalanceRow({ line: l, year, edit, waiting, onOpen, onDelete, onPending, onSaved }: {
  line: LeaveBalanceLine;
  year: number;
  /** HR and admins. */
  edit: boolean;
  waiting: Waiting;
  onOpen: () => void;
  onDelete: () => void;
  onPending?: () => void;
  onSaved: (msg: string) => void;
}) {
  const client = useQueryClient();
  const [open, setOpen] = useState<Field[]>([]);
  const [typed, setTyped] = useState<Partial<Record<Field, string>>>({});
  const [focus, setFocus] = useState<Field | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const r = l.rules!;
  const was: Record<Field, string> = { joined: l.joinedOn ?? '', given: r.given, used: r.used, left: r.left, salary: r.salary };
  const editing = open.length > 0;
  const fields: Field[] = ['joined', 'given', 'used', 'left', ...(r.overLeave ? [] : ['salary' as const])];

  // The numbers as they will be. Given and Used move the Balance; a typed Balance moves Used, and Given only when more is left than was given.
  const num = (f: Num) => Number(typed[f] ?? was[f]);
  const moved = num('given') - Number(was.given);
  const now = { ...was, ...typed } as Record<Field, string>;
  if (typed.left !== undefined) {
    const used = Number(was.used) + moved - (num('left') - Number(was.left));
    now.used = round(Math.max(0, used));
    if (used < 0 && typed.given === undefined) now.given = round(Number(was.given) - used);
  } else now.left = round(Number(was.left) + moved - (num('used') - Number(was.used)));

  const changed = (Object.keys(typed) as Field[]).filter((f) => typed[f]!.trim() !== was[f]);
  const bad = changed.find((f) => (f === 'joined' ? !typed.joined : !DAYS.test(f === 'left' ? typed.left!.trim().replace(/^-/, '') : typed[f]!.trim()) || Math.abs(Number(typed[f])) > 366));

  const start = (f: Field) => {
    if (!edit || busy || !fields.includes(f)) return;
    setErr('');
    setFocus(f);
    setOpen((o) => (o.includes(f) ? o : [...o, f]));
  };
  const stop = () => {
    setOpen([]);
    setTyped({});
    setErr('');
  };
  const type = (f: Field, value: string) =>
    setTyped((t) => {
      const next = { ...t, [f]: value };
      if (f === 'used') delete next.left;
      if (f === 'left') delete next.used;
      return next;
    });
  const save = async () => {
    if (busy || bad || !changed.length) return;
    setBusy(true);
    setErr('');
    const numbers = Object.fromEntries(changed.filter((f) => f !== 'joined').map((f) => [f, typed[f]!.trim()]));
    let joinedSaved = false;
    try {
      if (changed.includes('joined')) {
        await leaveBalancesApi.setJoined(l.userId, typed.joined!);
        joinedSaved = true;
      }
      // With no numbers this brings the stored leave in line with the new joined date.
      await registerEditApi.setLeaveNumbers(l.userId, { year, ...numbers });
      await client.invalidateQueries();
      stop();
      onSaved(`${l.name}: ${changed.map((f) => NAME[f]).join(', ')} saved`);
    } catch (e) {
      if (joinedSaved) {
        setTyped(({ joined: _saved, ...rest }) => rest);
        await client.invalidateQueries();
      }
      setErr(`${joinedSaved ? 'The joined date is saved. ' : ''}${failText(e, 'The change could not be saved. Try again.')}`);
    } finally {
      setBusy(false);
    }
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); void save(); }
    if (e.key === 'Escape' && !busy) { e.stopPropagation(); stop(); }
  };

  const small = (text: string) => <small style={{ display: 'block', color: 'var(--muted)', fontWeight: 400 }}>{text}</small>;
  const since = r.startsFrom && !r.startsFrom.totals ? small(`since ${fullDate(r.startsFrom.date)}`) : null;
  const cell = (f: Field, text: ReactNode) => {
    if (!edit) return text;
    if (open.includes(f)) {
      return (
        <input
          type={f === 'joined' ? 'date' : 'number'}
          step={f === 'joined' ? undefined : 0.5}
          aria-label={`${l.name}: ${NAME[f]}${f === 'joined' ? '' : ', in days'}`}
          aria-invalid={bad === f}
          className={cx('cellIn', f === 'joined' && 'date')}
          value={now[f]}
          disabled={busy}
          autoFocus={focus === f}
          onFocus={(e) => f !== 'joined' && e.target.select()}
          onChange={(e) => type(f, e.target.value)}
          onKeyDown={keys}
        />
      );
    }
    // A keyboard's Enter is a click without a pointer: it opens the box too.
    return <button type="button" className={cx('numB', 'dbl')} aria-label={`Edit ${l.name}: ${NAME[f]}`} title="Double-click to edit" onClick={(e) => e.detail === 0 && start(f)}>{editing && f !== 'joined' && now[f] !== was[f] ? <mark>{now[f]}</mark> : text}</button>;
  };
  const red = { color: 'var(--alert)' } as const;

  return (
    <>
      <tr className={cx(editing && 'editing')}>
        <td>
          <button type="button" className={cx('lnk')} onClick={onOpen} aria-label={`${l.name}'s leave record`}><b>{l.name}</b></button>
          {small([l.employeeId, l.department, l.hasLeft ? (l.leftOn ? `left ${fullDate(l.leftOn)}` : 'left') : null].filter(Boolean).join(' · ') || '—')}
        </td>
        <td style={{ whiteSpace: 'nowrap' }} onDoubleClick={() => start('joined')}>{cell('joined', l.joinedOn ? fullDate(l.joinedOn) : '—')}{l.internFrom && small(`Intern from ${fullDate(l.internFrom)}`)}</td>
        <td className={cx('n')} onDoubleClick={() => start('given')}>{cell('given', r.given)}{since}</td>
        <td className={cx('n')} onDoubleClick={() => start('used')}>{cell('used', r.used)}{since}</td>
        <td className={cx('n')}>
          {!waiting.count && !waiting.days ? '—' : (
            <>
              {onPending ? <button type="button" className={cx('numB')} aria-label={`${l.name}: pending approvals`} title="Open the pending approvals" onClick={onPending}>{waiting.count || daysText(waiting.days)}</button> : waiting.count || daysText(waiting.days)}
              {waiting.count > 0 && waiting.days > 0 && small(`${daysText(waiting.days)} leave ${waiting.days === 1 ? 'day' : 'days'}`)}
            </>
          )}
        </td>
        <td className={cx('n')} onDoubleClick={() => start('left')} style={Number(now.left) < 0 ? red : undefined} title={r.startsFrom ? `HR's sheet: ${r.startsFrom.left} left on ${fullDate(r.startsFrom.date)}. Leave after that day counts against it.` : undefined}>
          {cell('left', <b>{r.left}</b>)}{small(r.pools.map((p) => `${p.name} ${p.left}`).join(' · '))}
        </td>
        <td className={cx('n')} onDoubleClick={() => start('salary')} style={r.salary !== '0' ? { ...red, fontWeight: 700 } : undefined}>
          {r.overLeave ? <>No salary{small(`${r.overLeave} over leave`)}</> : cell('salary', r.salary)}
        </td>
        {edit && (
          <td className={cx('actC')}>
            {editing ? (
              <span className={cx('rowSave')}>
                <button type="button" className={cx('btn', 'p')} aria-label={`Save ${l.name}`} disabled={busy || !changed.length || !!bad} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
                <button type="button" className={cx('dots')} aria-label={`Cancel the changes for ${l.name}`} title="Cancel" disabled={busy} onClick={stop}><X size={16} aria-hidden="true" /></button>
              </span>
            ) : (
              <RowMenu
                label={`Actions for ${l.name}`}
                actions={[
                  { label: 'Edit', icon: <Pencil size={15} aria-hidden="true" />, onClick: () => { setErr(''); setFocus('joined'); setOpen(fields); } },
                  { label: 'Days and history', icon: <History size={15} aria-hidden="true" />, onClick: onOpen },
                  { label: 'Delete balance', icon: <Trash2 size={15} aria-hidden="true" />, danger: true, onClick: onDelete },
                ]}
              />
            )}
          </td>
        )}
      </tr>
      {(err || bad) && <tr><td colSpan={8} className={cx('rowErr')}><span role="alert">{err || (bad === 'joined' ? 'Pick the joined date.' : `Write ${NAME[bad!]} in days, such as 0, 5 or 6.5.`)}</span></td></tr>}
    </>
  );
}
