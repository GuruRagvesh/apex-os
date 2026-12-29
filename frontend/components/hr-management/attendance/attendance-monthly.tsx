'use client';

// Monthly register: the month for every person, counted with the monthly
// report's day rules. Files come from Export sheet, above the page.
// "Day by day" switches between the totals and the days. Removed by the owner: the "W" code and the "of which WFH" column.
// The monthly report has no payable-days rule, so that column shows "—" instead
// of an invented number. Paid leave left is the person's balance for the year
// (HR's balance sheet or an edit, else the leave policy), as on their Leave page.
import { useState, type ReactNode } from 'react';
import { CalendarDays, Eye, Pencil, Trash2 } from 'lucide-react';
import type { DayCode, MonthlyRegisterData } from './attendance-types';
import { NUMBER_LABEL, type EditTarget } from './register-edit';
import { NumberButton, RowMenu } from './row-menu';
import { DASH, Empty, NOT_PROCESSED, NO_MATCH, LeftButton, cx, initials, num, useTermProps } from './attendance-ui';
import { Info, IconNext, IconPrev, tipText, useTip } from '../people/people-ui';

const CODE: Record<Exclude<DayCode, ''>, [string, string, string, string]> = {
  P: ['P', '#E7F4EE', '#054A37', 'Present'],
  HD: ['½', '#FFF', '#3E4541', 'Half day'],
  L: ['L', '#A9DCC6', '#054A37', 'Paid leave'],
  LWP: ['U', '#3A3F3C', '#fff', 'Unpaid leave'],
  A: ['N', '#FDECEC', '#B4282D', 'No-show'],
  '?': ['?', '#FDEEEE', '#B4282D', 'Unresolved'],
  H: ['H', '#EEF0EF', '#3E4541', 'Holiday'],
  WO: ['–', '#F6F7F3', '#9AA39E', 'Weekly off'],
};
const DN = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function Code({ code, label }: { code: DayCode; label: string }) {
  const tipProps = useTip();
  if (!code) return <span style={{ color: 'var(--faint)' }}>·</span>;
  const x = CODE[code];
  return <span style={{ background: x[1], color: x[2] }} {...tipProps(tipText(label, x[3]))}>{x[0]}</span>;
}

export function AttendanceMonthly({
  data,
  left,
  onLeft,
  onPick,
  onEdit,
  onLeave,
  onPrev,
  onNext,
  canPrev,
  filtered,
  target,
}: {
  data: MonthlyRegisterData;
  /** Only the people who have left are shown. */
  left?: boolean;
  onLeft?: (on: boolean) => void;
  /** Open the person's month (the Attendance Console's employee-days drawer). */
  onPick?: (row: MonthlyRegisterData['rows'][number]) => void;
  /** HR and admins: open a number, a day or the whole row to edit or delete it. */
  onEdit?: (target: EditTarget) => void;
  /** Paid leave left: the person's leave for the year. */
  onLeave?: (row: MonthlyRegisterData['rows'][number]) => void;
  onPrev: () => void;
  onNext: () => void;
  canPrev: boolean;
  filtered: boolean;
  target: number;
}) {
  const tipProps = useTip();
  const term = useTermProps();
  const [mode, setMode] = useState<'sum' | 'day'>('sum');
  const rows = data.rows;
  const red = (v: ReactNode, on: boolean) => (on ? <b style={{ color: 'var(--alert)' }}>{v}</b> : v);
  const tot = (k: 'present' | 'halfDays' | 'paidLeave' | 'unpaidLeave' | 'noShow' | 'lateDays' | 'shortDays' | 'unresolved') => rows.reduce((s, r) => s + r[k], 0);
  const pcts = rows.map((r) => r.attendancePct).filter((v): v is number => v != null);
  const notInReport = tipText('Not in the monthly report', 'The monthly report has no rule for this yet, so it is not shown.');

  type Row = MonthlyRegisterData['rows'][number];
  const who = (r: Row) => ({ userId: r.personId, name: r.name, month: data.month });
  /** A number that opens the days behind it, for those who may change them. */
  const cell = (r: Row, key: NonNullable<EditTarget['number']> | 'leaveLeft', shown: ReactNode) => (
    <NumberButton
      label={`${r.name}: ${key === 'leaveLeft' ? 'Paid leave left' : NUMBER_LABEL[key]}`}
      onClick={!onEdit ? undefined : key === 'leaveLeft' ? onLeave && (() => onLeave(r)) : () => onEdit({ ...who(r), number: key, start: 'view' })}
    >
      {shown}
    </NumberButton>
  );
  const action = (r: Row) => onEdit && (
    <td className={cx('actC')}>
      <RowMenu
        label={`Actions for ${r.name}`}
        actions={[
          { label: 'Edit', icon: <Pencil size={15} aria-hidden="true" />, onClick: () => onEdit({ ...who(r), start: 'edit' }) },
          ...(onLeave ? [{ label: 'Edit leave left', icon: <CalendarDays size={15} aria-hidden="true" />, onClick: () => onLeave(r) }] : []),
          ...(onPick ? [{ label: 'Open the month', icon: <Eye size={15} aria-hidden="true" />, onClick: () => onPick(r) }] : []),
          { label: 'Delete', icon: <Trash2 size={15} aria-hidden="true" />, danger: true, onClick: () => onEdit({ ...who(r), start: 'delete' }) },
        ]}
      />
    </td>
  );

  return (
    <section className={cx('card', 'mt')}>
      <div className={cx('bar2', 'top')}>
        <div className={cx('stp')}>
          <h3 className={cx('ttl')}>Monthly register <Info tip="The month's attendance for every person you can see, counted with the monthly report rules." /></h3>
          <button type="button" className={cx('ib')} aria-label="Previous" disabled={!canPrev} onClick={onPrev}><IconPrev /></button>
          <b>{data.label}</b>
          <button type="button" className={cx('ib')} aria-label="Next" disabled={data.month >= data.thisMonth} title={data.month >= data.thisMonth ? 'This is this month: there are no later months yet' : undefined} onClick={onNext}><IconNext /></button>
        </div>
        <div className={cx('meta')}>
          {data.processed && (
            <>
              <span><b>{data.meta.workingDays}</b> working days</span>
              <span><b>{data.meta.holidays}</b> holiday{data.meta.holidays === 1 ? '' : 's'}</span>
              <span><b>{data.meta.weeklyOffs}</b> weekly offs</span>
            </>
          )}
          <span className={cx('pill')} style={{ ['--c' as string]: data.final ? 'var(--s2)' : 'var(--alert)' }} {...(data.final ? {} : { tabIndex: 0, ...tipProps(tipText('Provisional', 'This month is not closed yet, so every figure can still change. Accounts closes the month for salary.')) })}>{data.final ? 'Final · closed by Accounts' : 'Provisional · not closed'}</span>
          <LeftButton count={data.leftCount} on={left} onChange={onLeft} />
          <button type="button" className={cx('btn', mode === 'day' && 'p')} aria-pressed={mode === 'day'} title={mode === 'day' ? 'Back to the totals for each person' : undefined} onClick={() => setMode(mode === 'day' ? 'sum' : 'day')}>Day by day</button>
        </div>
      </div>
      {!data.processed ? (
        <Empty text={left ? 'No one who has left worked in this month' : filtered ? NO_MATCH : NOT_PROCESSED} h={200} />
      ) : (
        <div className={cx('tw')}>
          {mode === 'sum' ? (
            <table className={cx('mTab')}>
              <thead>
                <tr>
                  <th className={cx('stk')}>Employee</th><th>Department</th><th>Shift</th>
                  <th className={cx('n')}>Working days</th><th className={cx('n')}>Present</th><th className={cx('n')}>Half days</th>
                  <th {...term('Paid leave', cx('n'))}>Paid leave</th><th {...term('Unpaid leave', cx('n'))}>Unpaid leave</th><th {...term('No-show', cx('n'))}>No-show</th>
                  <th className={cx('n')}>Holidays</th><th className={cx('n')}>Weekly offs</th><th className={cx('n')}>Late days</th>
                  <th className={cx('n')}>Below 9 hours</th><th className={cx('n')}>Unresolved</th><th className={cx('n')}>Attendance %</th>
                  <th className={cx('n')}>Payable days</th><th className={cx('n')}>Paid leave left</th>{onEdit && <th className={cx('actC')}>Action</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.personId}>
                    <td className={cx('stk')}><div className={cx('who')}><i>{initials(r.name)}</i><span>{onPick ? <button type="button" className={cx('lnk')} onClick={() => onPick(r)} aria-label={`Open ${r.name}'s month`}><b>{r.name}</b></button> : <b>{r.name}</b>}<small>{r.employeeCode ?? DASH}{r.left ? ' · Left' : ''}</small></span></div></td>
                    <td>{r.department}</td>
                    <td className={cx('num')}>{r.shift ?? DASH}</td>
                    <td className={cx('n')}>{cell(r, 'workingDays', r.workingDays)}</td>
                    <td className={cx('n')}>{cell(r, 'present', r.present)}</td>
                    <td className={cx('n')}>{cell(r, 'halfDays', r.halfDays)}</td>
                    <td className={cx('n')}>{cell(r, 'paidLeave', num(r.paidLeave))}</td>
                    <td className={cx('n')}>{cell(r, 'unpaidLeave', red(num(r.unpaidLeave), r.unpaidLeave > 0))}</td>
                    <td className={cx('n')}>{cell(r, 'noShow', red(r.noShow, r.noShow > 0))}</td>
                    <td className={cx('n')}>{cell(r, 'holidays', r.holidays)}</td>
                    <td className={cx('n')}>{cell(r, 'weeklyOffs', r.weeklyOffs)}</td>
                    <td className={cx('n')}>{cell(r, 'lateDays', red(r.lateDays, r.lateDays >= 5))}</td>
                    <td className={cx('n')}>{cell(r, 'shortDays', r.shortDays)}</td>
                    <td className={cx('n')}>{cell(r, 'unresolved', red(r.unresolved, r.unresolved > 0))}</td>
                    <td className={cx('n')}>{cell(r, 'attendancePct', r.attendancePct == null ? DASH : red(`${r.attendancePct.toFixed(1)}%`, r.attendancePct < target))}</td>
                    <td className={cx('n')} {...(onEdit ? {} : { tabIndex: 0, ...tipProps(notInReport) })}>{cell(r, 'payable', DASH)}</td>
                    <td className={cx('n')}>{cell(r, 'leaveLeft', r.leaveLeft == null ? DASH : red(num(r.leaveLeft), r.leaveLeft < 0))}</td>
                    {action(r)}
                  </tr>
                ))}
                <tr className={cx('tot')}>
                  <td colSpan={3}>{rows.length} people</td>
                  <td className={cx('n')}>{DASH}</td>
                  <td className={cx('n')}>{tot('present')}</td>
                  <td className={cx('n')}>{tot('halfDays')}</td>
                  <td className={cx('n')}>{num(tot('paidLeave'))}</td>
                  <td className={cx('n')}>{num(tot('unpaidLeave'))}</td>
                  <td className={cx('n')}>{tot('noShow')}</td>
                  <td className={cx('n')}>{DASH}</td>
                  <td className={cx('n')}>{DASH}</td>
                  <td className={cx('n')}>{tot('lateDays')}</td>
                  <td className={cx('n')}>{tot('shortDays')}</td>
                  <td className={cx('n')}>{tot('unresolved')}</td>
                  <td className={cx('n')}>{pcts.length ? `${(pcts.reduce((s, v) => s + v, 0) / pcts.length).toFixed(1)}%` : DASH}</td>
                  <td className={cx('n')}>{DASH}</td>
                  <td className={cx('n')}>{DASH}</td>
                  {onEdit && <td className={cx('actC')} />}
                </tr>
              </tbody>
            </table>
          ) : (
            <table className={cx('mTab')}>
              <thead>
                <tr>
                  <th className={cx('stk')}>Employee</th>
                  {data.days.map((d) => <th key={d.day} className={cx('dc', d.off && 'off')}>{d.day}<small>{DN[d.dow]}</small></th>)}
                  <th className={cx('n')}>P</th><th className={cx('n')}>N</th><th className={cx('n')}>L</th><th className={cx('n')}>U</th><th className={cx('n')}>?</th>{onEdit && <th className={cx('actC')}>Action</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.personId}>
                    <td className={cx('stk')}>{onPick ? <button type="button" className={cx('lnk')} onClick={() => onPick(r)} aria-label={`Open ${r.name}'s month`}><b>{r.name}</b></button> : <b>{r.name}</b>}{r.left ? ' · Left' : ''}</td>
                    {r.codes.map((c, i) => <td key={i} className={cx('dg')}>{onEdit && c ? <button type="button" className={cx('numB')} aria-label={`Edit ${r.name}, ${i + 1} ${data.label}`} onClick={() => onEdit({ ...who(r), date: `${data.month}-${String(i + 1).padStart(2, '0')}`, start: 'view' })}><Code code={c} label={`${r.name} · ${i + 1} ${data.label}`} /></button> : <Code code={c} label={`${r.name} · ${i + 1} ${data.label}`} />}</td>)}
                    <td className={cx('n')}>{cell(r, 'present', r.present)}</td>
                    <td className={cx('n')}>{cell(r, 'noShow', red(r.noShow, r.noShow > 0))}</td>
                    <td className={cx('n')}>{cell(r, 'paidLeave', num(r.paidLeave))}</td>
                    <td className={cx('n')}>{cell(r, 'unpaidLeave', red(num(r.unpaidLeave), r.unpaidLeave > 0))}</td>
                    <td className={cx('n')}>{cell(r, 'unresolved', red(r.unresolved, r.unresolved > 0))}</td>
                    {action(r)}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {mode === 'day' && (
        <div className={cx('mleg')}>
          {Object.values(CODE).map((x) => <span key={x[3]}><i style={{ background: x[1], color: x[2] }}>{x[0]}</i>{x[3]}</span>)}
        </div>
      )}
      <div className={cx('scale')} style={{ marginTop: 10 }}>
        Payable days are not in the monthly report yet, so they show “—”. <span className={cx('tc')}>To confirm: copy the payroll rule</span>
      </div>
    </section>
  );
}
