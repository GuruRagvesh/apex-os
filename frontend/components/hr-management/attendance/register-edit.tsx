'use client';

// The pop-up behind every number of the Monthly register, and Edit / Delete of
// a row or a day: the days counted in the number, what each one is, and
// buttons to change them. Nothing here stores a number. The server changes the
// days, so leave, salary, calendars and reports follow, and it can be undone.
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Trash2, Undo2 } from 'lucide-react';
import { Select } from '@apex/shared-ui';
import { cx, fullDate, weekdayDate } from './attendance-ui';
import { failText } from './leave-balances-api';
import { attendanceRulesApi, attendanceRulesKeys } from './attendance-rules-api';
import { registerEditApi, registerEditKeys, type DayChoice, type RegisterEditDay, type RegisterNumber } from './register-edit-api';

export type EditStart = 'view' | 'edit' | 'delete';
/** What was clicked: a number, a row (neither), or one day. */
export interface EditTarget {
  userId: string;
  name: string;
  /** yyyy-MM */
  month: string;
  number?: RegisterNumber | 'payable';
  date?: string;
  start: EditStart;
}

export const NUMBER_LABEL: Record<RegisterNumber | 'payable', string> = {
  workingDays: 'Working days', present: 'Present', halfDays: 'Half days', paidLeave: 'Paid leave', unpaidLeave: 'Unpaid leave', noShow: 'No-show',
  holidays: 'Holidays', weeklyOffs: 'Weekly offs', lateDays: 'Late days', shortDays: 'Below 9 hours', unresolved: 'Unresolved', attendancePct: 'Attendance %', payable: 'Payable days',
};

const CHOICES: Array<[DayChoice, string, string]> = [
  ['PRESENT', 'Present', 'If you write the times, late arrival, short hours and any cut follow the rules. If you leave them, nothing is cut.'],
  ['EXCUSED', 'Present, late or short hours excused', 'The late arrival or short hours are not counted and cost nothing.'],
  ['HALF_DAY', 'Half day', 'Half a day is cut: from leave first, then from salary.'],
  ['LEAVE', 'Paid leave', 'One day comes out of their leave. If no leave is left, it is cut from salary.'],
  ['UNPAID', 'Unpaid leave', 'One day is cut from salary.'],
  ['ABSENT', 'No-show', 'One day is cut: from leave first, then from salary.'],
  ['WEEKLY_OFF', 'Weekly off', 'A day off for this person only. Nothing is cut.'],
  ['HOLIDAY', 'Holiday', 'A holiday for this person only. Nothing is cut.'],
  ['CLEAR', 'Not decided yet', 'The day is not counted, no leave or salary is cut, and it is listed under Unresolved until someone decides it.'],
];
const LABEL = Object.fromEntries(CHOICES.map(([k, l]) => [k, l])) as Record<DayChoice, string>;
const HELP = Object.fromEntries(CHOICES.map(([k, , h]) => [k, h])) as Record<DayChoice, string>;
const WORKED: DayChoice[] = ['PRESENT', 'EXCUSED', 'HALF_DAY'];

/** Setting a day to this adds it to the number. */
const ADDS: Partial<Record<RegisterNumber, DayChoice>> = {
  present: 'PRESENT', halfDays: 'HALF_DAY', paidLeave: 'LEAVE', unpaidLeave: 'UNPAID', noShow: 'ABSENT', holidays: 'HOLIDAY', weeklyOffs: 'WEEKLY_OFF', unresolved: 'CLEAR',
};
/** What Delete turns the days into unless HR picks something else. Unresolved has to be decided. */
const deleteTo = (n?: RegisterNumber): DayChoice | '' => (n === 'lateDays' || n === 'shortDays' ? 'EXCUSED' : n === 'unresolved' ? '' : 'CLEAR');
/** Choices that would leave the day in the number. */
const keeps = (n: RegisterNumber | undefined): DayChoice[] =>
  !n ? [] : n === 'present' ? ['PRESENT', 'EXCUSED'] : n === 'lateDays' || n === 'shortDays' ? ['PRESENT'] : n === 'attendancePct' ? ['PRESENT', 'EXCUSED', 'HALF_DAY', 'ABSENT'] : ADDS[n] ? [ADDS[n]!] : [];
const NO_DELETE: Partial<Record<RegisterNumber, string>> = {
  workingDays: 'Working days come from the company calendar',
  holidays: 'Holidays come from the company calendar',
  weeklyOffs: 'Weekly offs come from the company calendar',
};
/** One-click buttons on each day. */
const QUICK: Partial<Record<RegisterNumber, Array<[DayChoice, string]>>> = {
  paidLeave: [['UNPAID', 'Mark as unpaid']],
  unpaidLeave: [['LEAVE', 'Mark as paid']],
};
/** "Mark as" on each day: the columns of the register. Late and short days need the times, so they open the form. */
const MARK: Array<[string, string, DayChoice, string?]> = [
  ['working', 'Working day', 'PRESENT'],
  ['present', 'Present', 'PRESENT'],
  ['half', 'Half day', 'HALF_DAY'],
  ['paid', 'Paid leave', 'LEAVE'],
  ['unpaid', 'Unpaid leave', 'UNPAID'],
  ['noShow', 'No-show', 'ABSENT'],
  ['holiday', 'Holiday', 'HOLIDAY'],
  ['weeklyOff', 'Weekly off', 'WEEKLY_OFF'],
  ['late', 'Late day', 'PRESENT', 'Write the punch-in time. Apex counts the day as late from the rules.'],
  ['short', 'Below 9 hours', 'PRESENT', 'Write both times. Apex counts the day as below 9 hours from them.'],
  ['unresolved', 'Unresolved', 'CLEAR'],
];
const STATUS_TEXT: Record<string, string> = {
  Absent: 'No-show', 'Approved Leave': 'Paid leave', 'LWP / Unpaid Leave': 'Unpaid leave', 'Needs Review / Unresolved': 'Unresolved', 'Holiday Worked': 'Present on a day off', 'Short Hours': 'Present, below 9 hours', Late: 'Present, late',
};
const statusOf = (d: RegisterEditDay) => (d.status === 'Late' || d.status === 'Short Hours'
  ? `Present${d.counts.includes('lateDays') ? ', late' : ''}${d.counts.includes('shortDays') ? ', below 9 hours' : ''}`
  : STATUS_TEXT[d.status] ?? d.status);
const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
const muted = { color: 'var(--muted)' } as const;
const field = { display: 'block', fontSize: 12.5, color: 'var(--muted)', marginBottom: 4 } as const;
const text = { fontWeight: 400, textAlign: 'left' } as const;

/** `tall`: room for the dropdowns to open inside the pop-up. */
function Shell({ title, onClose, busy, tall, children, footer }: { title: string; tall?: boolean; onClose: () => void; busy: boolean; children: React.ReactNode; footer: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);
  return (
    <div className={cx('mdl')} role="dialog" aria-modal="true" aria-labelledby="register-edit-title">
      <div className={cx('mbox')} style={{ width: 'min(720px, calc(calc(100vw / var(--apex-zoom, 1)) - 24px))' }}>
        <div className={cx('ch')} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'nowrap' }}>
          <h3 id="register-edit-title">{title}</h3>
          <button type="button" className={cx('ib')} aria-label="Close" disabled={busy} onClick={onClose}>×</button>
        </div>
        <div className={cx('bd')} style={{ minHeight: tall ? 'min(380px, calc(60vh / var(--apex-zoom, 1)))' : undefined, maxHeight: 'calc(70vh / var(--apex-zoom, 1))', overflowY: 'auto' }}>{children}</div>
        <div className={cx('mfoot')}>{footer}</div>
      </div>
    </div>
  );
}

export function RegisterEditDialog({ target, onClose }: { target: EditTarget; onClose: () => void }) {
  const client = useQueryClient();
  const number = target.number === 'payable' ? undefined : target.number;
  const [mode, setMode] = useState<EditStart>(target.number === 'payable' ? 'view' : target.start);
  /** The days ticked by hand; null until then, when the days of the number are. */
  const [picked, setPicked] = useState<string[] | null>(null);
  const [wanted, setWanted] = useState('');
  const [others, setOthers] = useState(false);
  const [choice, setChoice] = useState<DayChoice | ''>('');
  const [times, setTimes] = useState<{ in: string; out: string } | null>(null);
  const [reason, setReason] = useState('');
  /** What to write, when "Mark as" needs the times. */
  const [ask, setAsk] = useState('');
  const [last, setLast] = useState<{ dates: string[]; text: string } | null>(null);
  const q = useQuery({ queryKey: registerEditKeys.month(target.userId, target.month), queryFn: () => registerEditApi.month(target.userId, target.month), enabled: target.number !== 'payable', retry: false, meta: { persist: false } });

  const save = useMutation({
    mutationFn: async (v: { dates: string[]; to?: DayChoice; in?: string; out?: string; reason?: string; undo?: boolean }) =>
      v.undo ? registerEditApi.undo(target.userId, v.dates) : registerEditApi.change(target.userId, { dates: v.dates, to: v.to!, in: v.in || undefined, out: v.out || undefined, reason: v.reason! }),
    onSuccess: async (_, v) => {
      setLast(v.undo ? { dates: [], text: `Put back ${days(v.dates.length)}.` } : { dates: v.dates, text: `${v.dates.length === 1 ? fullDate(v.dates[0]) : days(v.dates.length)} set to ${LABEL[v.to!]}.` });
      reset('view');
      // Registers, leave, calendars, analytics: whatever is on the screen reads the days again.
      await client.invalidateQueries();
    },
  });

  function reset(to: EditStart, date?: string) {
    setMode(to);
    setPicked(date ? [date] : null);
    setWanted('');
    setOthers(false);
    setChoice('');
    setTimes(null);
    setReason('');
    setAsk('');
    if (to !== 'view') setLast(null);
  }

  const title = `${target.number ? `${NUMBER_LABEL[target.number]} · ` : target.date ? `${fullDate(target.date)} · ` : ''}${target.name}`;
  const close = <button type="button" className={cx('btn')} disabled={save.isPending} onClick={onClose}>Close</button>;
  if (target.number === 'payable') {
    return <Shell title={title} onClose={onClose} busy={false} footer={<><span />{close}</>}><p style={{ margin: 0 }}>Payable days have no rule yet, so there is no number to change. It appears here once the payroll rule is confirmed.</p></Shell>;
  }
  const data = q.data;
  if (!data) return <Shell title={title} onClose={onClose} busy={false} footer={<><span />{close}</>}><p role={q.isError ? 'alert' : 'status'} style={{ margin: 0, color: q.isError ? 'var(--alert)' : 'var(--muted)' }}>{q.isError ? failText(q.error, 'The days could not be loaded.') : 'Loading the days…'}</p></Shell>;

  const all = data.days.filter((d) => d.code !== '' || d.date === target.date);
  const off = (d: RegisterEditDay) => d.code === 'H' || d.code === 'WO';
  const counted = target.date ? all.filter((d) => d.date === target.date) : number ? all.filter((d) => d.counts.includes(number)) : all;
  const inNumber = new Set(counted.map((d) => d.date));
  const goal = wanted === '' ? counted.length : Number(wanted);
  const diff = number && !target.date && Number.isInteger(goal) ? goal - counted.length : 0;
  const more = diff > 0;
  const deletable = counted.filter((d) => number || target.date || !off(d));
  const selected = mode === 'delete' ? picked ?? deletable.map((d) => d.date)
    : picked ?? (diff < 0 ? counted.slice(diff).map((d) => d.date) : more ? [] : number || target.date ? counted.map((d) => d.date) : []);
  const to: DayChoice | '' = choice || (mode === 'delete' ? deleteTo(number) : more ? ADDS[number!] ?? '' : '');
  const shownTimes = times ?? (selected.length === 1 ? { in: all.find((d) => d.date === selected[0])?.in ?? '', out: all.find((d) => d.date === selected[0])?.out ?? '' } : { in: '', out: '' });
  const options = CHOICES.filter(([k]) => (mode === 'delete' || diff < 0 ? !keeps(number).includes(k) : true));
  const shown = mode === 'edit' && (others || more) ? all : mode === 'delete' && picked ? counted.filter((d) => picked.includes(d.date)) : counted;
  const rightCount = !diff || selected.length === Math.abs(diff);
  const valid = selected.length > 0 && !!to && (reason.trim() === '' || reason.trim().length >= 5) && (!ask || !!times?.in) && rightCount && (wanted === '' || (Number.isInteger(goal) && goal >= 0 && goal <= all.length));
  const noDelete = number && NO_DELETE[number];
  const submit = () => save.mutate({ dates: selected, to: to as DayChoice, reason: reason.trim() || (mode === 'delete' ? 'Deleted in the register' : 'Changed in the register'), ...(times && WORKED.includes(to as DayChoice) && mode === 'edit' ? times : {}) });
  const mark = (d: RegisterEditDay, key: string) => {
    const m = MARK.find(([k]) => k === key);
    if (!m) return;
    if (!m[3]) { save.mutate({ dates: [d.date], to: m[2], reason: `Marked as ${m[1].toLowerCase()} in the register` }); return; }
    reset('edit', d.date);
    setChoice(m[2]);
    setAsk(m[3]);
    setTimes({ in: d.in ?? '', out: d.out ?? '' });
  };
  const tick = (date: string) => setPicked(selected.includes(date) ? selected.filter((d) => d !== date) : [...selected, date]);

  return (
    <Shell
      title={`${title} · ${fullDate(`${target.month}-01`).slice(3)}`}
      onClose={onClose}
      busy={save.isPending}
      tall
      footer={
        <>
          <span role="alert" style={{ color: 'var(--alert)', fontSize: 12.5, fontWeight: 600 }}>{save.isError ? failText(save.error, 'The change could not be saved. Try again.') : ''}</span>
          <span style={{ display: 'flex', gap: 8, whiteSpace: 'nowrap' }}>
            {mode === 'view' ? (
              <>
                {data.canEdit && <button type="button" className={cx('btn', 'icoB', 'del')} disabled={!!noDelete || !deletable.length || save.isPending} title={noDelete || (deletable.length ? undefined : 'It is already 0')} onClick={() => reset('delete')}><Trash2 size={14} aria-hidden="true" />Delete</button>}
                {data.canEdit && <button type="button" className={cx('btn', 'icoB')} disabled={save.isPending} onClick={() => reset('edit')}><Pencil size={14} aria-hidden="true" />Edit</button>}
                {close}
              </>
            ) : (
              <>
                <button type="button" className={cx('btn')} disabled={save.isPending} onClick={() => reset('view')}>Cancel</button>
                <button type="button" className={cx('btn', 'p')} disabled={!valid || save.isPending || !data.canEdit} onClick={submit}>{save.isPending ? 'Saving…' : mode === 'delete' ? `Delete ${days(selected.length)}` : `Save ${days(selected.length)}`}</button>
              </>
            )}
          </span>
        </>
      }
    >
      {data.blocked && <p style={{ ...muted, margin: '0 0 10px' }}>{data.blocked}</p>}
      {last && (
        <p role="status" className={cx('saved')}>
          <span>{last.text}</span>
          {last.dates.length > 0 && <button type="button" className={cx('btn', 'icoB')} disabled={save.isPending} onClick={() => save.mutate({ dates: last.dates, undo: true })}><Undo2 size={14} aria-hidden="true" />Undo</button>}
        </p>
      )}
      {number && mode === 'view' && !target.date && <p style={{ margin: '0 0 10px' }}><b style={{ fontSize: 22 }}>{counted.length}</b> <span style={muted}>{number === 'attendancePct' ? 'days counted in Attendance %: present, half days and no-shows' : counted.length === 1 ? 'day' : 'days'}</span></p>}

      {mode !== 'view' && data.canEdit && (
        <form className={cx('edF')} onSubmit={(e) => { e.preventDefault(); if (valid && !save.isPending) submit(); }}>
          {mode === 'delete' && (
            <p style={{ margin: 0 }}>
              {number && !picked ? <>{NUMBER_LABEL[number]} becomes <b>0</b>: </> : null}{selected.length === 1 ? `${weekdayDate(selected[0])} is cleared` : `${days(selected.length)} are cleared`}. The punches stay stored, and you can undo it.
            </p>
          )}
          <div className={cx('edR')}>
            {mode === 'edit' && number && !target.date && ADDS[number] && (
              <label><span style={field}>Number</span><input aria-label={`New number for ${NUMBER_LABEL[number]}`} type="number" min={0} max={all.length} step={1} value={wanted === '' ? counted.length : wanted} onChange={(e) => { setWanted(e.target.value); setPicked(null); setChoice(''); setTimes(null); }} className={cx('btn')} style={{ ...text, width: 84 }} /></label>
            )}
            <label style={{ flex: '1 1 200px' }}>
              <span style={field}>{mode === 'delete' ? 'These days become' : 'Set the ticked days to'}</span>
              <Select triggerClassName={cx('btn', 'selB')} aria-label="What the days become" value={to} onChange={(e) => setChoice(e.target.value as DayChoice)}>
                <option value="">Choose…</option>
                {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            </label>
            {mode === 'edit' && WORKED.includes(to as DayChoice) && (['in', 'out'] as const).map((k) => (
              <label key={k}><span style={field}>{k === 'in' ? 'Punch in' : 'Punch out'}</span><input type="time" aria-label={k === 'in' ? 'Punch in' : 'Punch out'} value={shownTimes[k]} onChange={(e) => setTimes({ ...shownTimes, [k]: e.target.value })} className={cx('btn')} style={text} /></label>
            ))}
          </div>
          {ask && <p style={{ margin: 0, fontSize: 12.5, fontWeight: 600 }}>{ask}</p>}
          {to && <p style={{ ...muted, margin: 0, fontSize: 12.5 }}>{HELP[to]}</p>}
          {diff !== 0 && <p style={{ margin: 0, fontSize: 12.5, fontWeight: 600, color: rightCount ? 'var(--muted)' : 'var(--alert)' }}>{more ? `Tick ${days(diff)} to add` : `${days(-diff)} to take out`}: {selected.length} ticked.</p>}
          <label><span style={field}>Reason (optional)</span><input aria-label="Reason" maxLength={300} placeholder="Why it changes" value={reason} onChange={(e) => setReason(e.target.value)} className={cx('btn')} style={{ ...text, width: '100%' }} /></label>
          <button type="submit" hidden />
        </form>
      )}

      {shown.length === 0 ? <p style={{ ...muted, margin: 0 }}>{mode === 'edit' ? 'No day is counted here yet. Raise the number to add days.' : 'No day is counted here.'}</p> : (
        <ul className={cx('edL')}>
          {shown.map((d) => (
            <li key={d.date} className={cx(mode === 'edit' && inNumber.has(d.date) && 'in')}>
              <label>
                {mode === 'edit' && <input type="checkbox" checked={selected.includes(d.date)} onChange={() => tick(d.date)} aria-label={weekdayDate(d.date)} />}
                <span><b>{weekdayDate(d.date)}</b><small>{statusOf(d) || 'No record'}{d.in || d.out ? ` · ${d.in ?? '—'} to ${d.out ?? '—'}` : ''}{d.edited ? ` · changed by ${d.edited.by}: ${d.edited.reason}` : ''}</small></span>
              </label>
              {mode === 'view' && data.canEdit && (
                <span>
                  {(number && QUICK[number] ? QUICK[number]! : []).map(([k, l]) => <button key={k} type="button" className={cx('btn')} disabled={save.isPending} aria-label={`${l}: ${weekdayDate(d.date)}`} onClick={() => save.mutate({ dates: [d.date], to: k, reason: `Marked as ${LABEL[k].toLowerCase()} in the register` })}>{l}</button>)}
                  <span className={cx('mark')}>
                    <Select triggerClassName={cx('btn', 'selB')} aria-label={`Mark ${weekdayDate(d.date)} as`} value="" disabled={save.isPending} onChange={(e) => mark(d, e.target.value)}>
                      <option value="">Mark as…</option>
                      {MARK.filter(([k]) => !off(d) || d.edited || k === 'working' || k === 'present').map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </Select>
                  </span>
                  {d.edited && <button type="button" className={cx('dots')} disabled={save.isPending} title="Undo this change" aria-label={`Undo the change of ${weekdayDate(d.date)}`} onClick={() => save.mutate({ dates: [d.date], undo: true })}><Undo2 size={15} aria-hidden="true" /></button>}
                  <button type="button" className={cx('dots')} disabled={save.isPending} title="Edit this day" aria-label={`Edit ${weekdayDate(d.date)}`} onClick={() => reset('edit', d.date)}><Pencil size={15} aria-hidden="true" /></button>
                  <button type="button" className={cx('dots', 'del')} disabled={save.isPending || (off(d) && !d.edited)} title={off(d) && !d.edited ? 'A day off in the company calendar' : 'Delete this day'} aria-label={`Delete ${weekdayDate(d.date)}`} onClick={() => reset('delete', d.date)}><Trash2 size={15} aria-hidden="true" /></button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {mode === 'edit' && number && !target.date && !more && counted.length < all.length && (
        <button type="button" className={cx('btn')} style={{ marginTop: 10 }} aria-pressed={others} onClick={() => setOthers(!others)}>{others ? 'Hide the other days' : 'Show the other days of the month'}</button>
      )}
    </Shell>
  );
}

/** Leave left (or given) for the year: Edit writes a new number, Delete makes it 0. */
export function LeaveNumberDialog({ userId, name, year, what = 'left', given, start = 'view', onClose, onRecord }: {
  userId: string; name: string; year: number; what?: 'left' | 'given'; given?: string; start?: EditStart; onClose: () => void; onRecord?: () => void;
}) {
  const client = useQueryClient();
  const [mode, setMode] = useState<EditStart>(start);
  const [value, setValue] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const q = useQuery({ queryKey: attendanceRulesKeys.record(userId, year), queryFn: () => attendanceRulesApi.record(userId, year), retry: false, meta: { persist: false } });
  const d = q.data?.active ? q.data : null;
  const label = what === 'left' ? 'Paid leave left' : 'Leave given';
  const now = !d ? null : what === 'left' ? Number(d.totals.left) : Number(given ?? d.totals.given);
  const next = mode === 'delete' ? 0 : value === null ? now : value.trim() === '' ? NaN : Number(value);
  // Given and left move together: a day more given is a day more left.
  const left = !d || now === null || next === null ? NaN : what === 'left' ? next : Math.round((Number(d.totals.left) + next - now) * 10000) / 10000;
  const save = useMutation({
    mutationFn: () => registerEditApi.setLeaveLeft(userId, { year, left: String(left), reason: reason.trim() }),
    onSuccess: async (r) => {
      setNote(`Leave left changed from ${r.before} to ${r.left}.`);
      setMode('view');
      setValue(null);
      setReason('');
      await client.invalidateQueries();
    },
  });
  const valid = Number.isFinite(left) && left >= 0 && next !== null && next >= 0 && next !== now && reason.trim().length >= 5;
  return (
    <Shell
      title={`${label} · ${name}`}
      onClose={onClose}
      busy={save.isPending}
      footer={
        <>
          <span role="alert" style={{ color: 'var(--alert)', fontSize: 12.5, fontWeight: 600 }}>{save.isError ? failText(save.error, 'The change could not be saved. Try again.') : mode !== 'view' && left < 0 ? 'More than this is already used.' : ''}</span>
          <span style={{ display: 'flex', gap: 8 }}>
            {mode === 'view' ? (
              <>
                {d && <button type="button" className={cx('btn', 'icoB', 'del')} disabled={now === 0} title={now === 0 ? 'It is already 0' : undefined} onClick={() => { setNote(''); setMode('delete'); }}><Trash2 size={14} aria-hidden="true" />Delete</button>}
                {d && <button type="button" className={cx('btn', 'icoB')} onClick={() => { setNote(''); setMode('edit'); }}><Pencil size={14} aria-hidden="true" />Edit</button>}
                <button type="button" className={cx('btn')} onClick={onClose}>Close</button>
              </>
            ) : (
              <>
                <button type="button" className={cx('btn')} disabled={save.isPending} onClick={() => { setMode('view'); setValue(null); save.reset(); }}>Cancel</button>
                <button type="button" className={cx('btn', 'p')} disabled={!valid || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : mode === 'delete' ? 'Make it 0' : 'Save'}</button>
              </>
            )}
          </span>
        </>
      }
    >
      {q.isPending && <p role="status" style={{ ...muted, margin: 0 }}>Loading the leave…</p>}
      {q.isError && <p role="alert" style={{ color: 'var(--alert)', margin: 0 }}>{failText(q.error, 'The leave could not be loaded.')}</p>}
      {q.data && !d && <p style={{ margin: 0 }}>The attendance and leave rules do not cover this year yet. Change the balance on Leave balances.</p>}
      {d && (
        <>
          {note && <p role="status" className={cx('saved')}><span>{note}</span></p>}
          <p style={{ margin: '0 0 10px' }}><b style={{ fontSize: 22 }}>{now}</b> <span style={muted}>days · used {d.totals.used} · left {d.totals.left}</span></p>
          {mode === 'view' && onRecord && <button type="button" className={cx('btn')} onClick={onRecord}>Open the leave record</button>}
          {mode !== 'view' && (
            <form className={cx('edF')} onSubmit={(e) => { e.preventDefault(); if (valid && !save.isPending) save.mutate(); }}>
              {mode === 'delete' ? <p style={{ margin: 0 }}>{label} becomes <b>0</b>. It is saved as a change by HR in the leave record, so it can be set back.</p> : (
                <label><span style={field}>{label}, in days</span><input aria-label={`${label}, in days`} type="number" min={0} max={366} step={0.5} value={value ?? now ?? ''} onChange={(e) => setValue(e.target.value)} className={cx('btn')} style={{ ...text, width: 120 }} /></label>
              )}
              <label><span style={field}>Reason</span><input aria-label="Reason" maxLength={300} placeholder="Why it changes (at least 5 letters)" value={reason} onChange={(e) => setReason(e.target.value)} className={cx('btn')} style={{ ...text, width: '100%' }} /></label>
              <button type="submit" hidden />
            </form>
          )}
        </>
      )}
    </Shell>
  );
}
