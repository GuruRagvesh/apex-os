'use client';

// Monthly register: the month for every person, counted with the monthly
// report's day rules. "Download for people shown" is the monthly report file for
// exactly these people (owner decision 7 Dec 2026). Removed by the owner: the "W" code and the "of which WFH" column.
// The monthly report has no payable-days rule, so that column shows "—" instead
// of an invented number. Paid leave left is the person's balance for the year
// (HR's balance sheet or an edit, else the leave policy), as on their Leave page.
import { useState, type ReactNode } from 'react';
import type { DayCode, MonthlyRegisterData } from './attendance-types';
import { DASH, Empty, NOT_PROCESSED, NO_MATCH, cx, initials, num, useTermProps } from './attendance-ui';
import { Info, IconDownload, IconNext, IconPrev, tipText, useTip } from '../people/people-ui';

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
  onPick,
  onPrev,
  onNext,
  canPrev,
  onDownload,
  downloading,
  filtered,
  target,
}: {
  data: MonthlyRegisterData;
  /** Open the person's month (the Attendance Console's employee-days drawer). */
  onPick?: (row: MonthlyRegisterData['rows'][number]) => void;
  onPrev: () => void;
  onNext: () => void;
  canPrev: boolean;
  onDownload: (format: 'xlsx' | 'zip') => void;
  downloading: boolean;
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

  return (
    <section className={cx('card', 'mt')}>
      <div className={cx('ch')}>
        <h3>
          Monthly register <Info tip="The month's attendance for every person you can see, counted with the monthly report rules. The download is the monthly report for exactly the people shown here (your scope and filters): the workbook, or the same tables as a CSV package." />
        </h3>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <div className={cx('tg')} role="group" aria-label="Register layout">
            <button type="button" className={cx(mode === 'sum' && 'on')} aria-pressed={mode === 'sum'} onClick={() => setMode('sum')}>Summary</button>
            <button type="button" className={cx(mode === 'day' && 'on')} aria-pressed={mode === 'day'} onClick={() => setMode('day')}>Day by day</button>
          </div>
          {data.canDownloadReport && (
            <>
              <button type="button" className={cx('dl')} onClick={() => onDownload('xlsx')} disabled={downloading}>
                <IconDownload />
                {downloading ? 'Preparing…' : 'Download for people shown'}
              </button>
              <button type="button" className={cx('btn')} onClick={() => onDownload('zip')} disabled={downloading}>
                CSV package (.zip)
              </button>
            </>
          )}
        </div>
      </div>
      <div className={cx('bar2')}>
        <div className={cx('stp')}>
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
        </div>
      </div>
      {!data.processed ? (
        <Empty text={filtered ? NO_MATCH : NOT_PROCESSED} h={200} />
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
                  <th className={cx('n')}>Payable days</th><th className={cx('n')}>Paid leave left</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.personId}>
                    <td className={cx('stk')}><div className={cx('who')}><i>{initials(r.name)}</i><span>{onPick ? <button type="button" className={cx('lnk')} onClick={() => onPick(r)} aria-label={`Open ${r.name}'s month`}><b>{r.name}</b></button> : <b>{r.name}</b>}<small>{r.employeeCode ?? DASH}</small></span></div></td>
                    <td>{r.department}</td>
                    <td className={cx('num')}>{r.shift ?? DASH}</td>
                    <td className={cx('n')}>{r.workingDays}</td>
                    <td className={cx('n')}>{r.present}</td>
                    <td className={cx('n')}>{r.halfDays}</td>
                    <td className={cx('n')}>{num(r.paidLeave)}</td>
                    <td className={cx('n')}>{red(num(r.unpaidLeave), r.unpaidLeave > 0)}</td>
                    <td className={cx('n')}>{red(r.noShow, r.noShow > 0)}</td>
                    <td className={cx('n')}>{r.holidays}</td>
                    <td className={cx('n')}>{r.weeklyOffs}</td>
                    <td className={cx('n')}>{red(r.lateDays, r.lateDays >= 5)}</td>
                    <td className={cx('n')}>{r.shortDays}</td>
                    <td className={cx('n')}>{red(r.unresolved, r.unresolved > 0)}</td>
                    <td className={cx('n')}>{r.attendancePct == null ? DASH : red(`${r.attendancePct.toFixed(1)}%`, r.attendancePct < target)}</td>
                    <td className={cx('n')} tabIndex={0} {...tipProps(notInReport)}>{DASH}</td>
                    <td className={cx('n')}>{r.leaveLeft == null ? DASH : red(num(r.leaveLeft), r.leaveLeft < 0)}</td>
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
                </tr>
              </tbody>
            </table>
          ) : (
            <table className={cx('mTab')}>
              <thead>
                <tr>
                  <th className={cx('stk')}>Employee</th>
                  {data.days.map((d) => <th key={d.day} className={cx('dc', d.off && 'off')}>{d.day}<small>{DN[d.dow]}</small></th>)}
                  <th className={cx('n')}>P</th><th className={cx('n')}>N</th><th className={cx('n')}>L</th><th className={cx('n')}>U</th><th className={cx('n')}>?</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.personId}>
                    <td className={cx('stk')}>{onPick ? <button type="button" className={cx('lnk')} onClick={() => onPick(r)} aria-label={`Open ${r.name}'s month`}><b>{r.name}</b></button> : <b>{r.name}</b>}</td>
                    {r.codes.map((c, i) => <td key={i} className={cx('dg')}><Code code={c} label={`${r.name} · ${i + 1} ${data.label}`} /></td>)}
                    <td className={cx('n')}>{r.present}</td>
                    <td className={cx('n')}>{red(r.noShow, r.noShow > 0)}</td>
                    <td className={cx('n')}>{num(r.paidLeave)}</td>
                    <td className={cx('n')}>{red(num(r.unpaidLeave), r.unpaidLeave > 0)}</td>
                    <td className={cx('n')}>{red(r.unresolved, r.unresolved > 0)}</td>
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
