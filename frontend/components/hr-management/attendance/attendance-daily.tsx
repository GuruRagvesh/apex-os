'use client';

// Daily register: one row per person with a stored record for the day, every
// session, and an Excel download for HR and admins (formula-safe, built on the
// server). Removed by the owner: the PDF button, the work-from-home tile and
// the "Where" column.
import { useState } from 'react';
import type { DailyRegisterData, DailyStatus } from './attendance-types';
import { DASH, Empty, NOT_PROCESSED, NO_MATCH, cx, hm, initials, longWeekday, useTermProps, weekdayDate } from './attendance-ui';
import Link from 'next/link';
import { Info, IconDownload, IconNext, IconPrev } from '../people/people-ui';

const DST: Record<DailyStatus, [string, string]> = {
  in: ['In', 'var(--s2)'],
  lt: ['Late', 'var(--s4)'],
  lv: ['On leave', 'var(--s5)'],
  ab: ['No-show', 'var(--alert)'],
  mp: ['Missing punch-out', 'var(--alert)'],
  off: ['Weekly off', 'var(--s6)'],
  chk: ['To check', 'var(--s4)'],
};
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)} vs yesterday`;
const inTile = (s: DailyStatus) => s === 'in' || s === 'lt' || s === 'mp';

export function AttendanceDaily({
  data,
  onPick,
  onPrev,
  onNext,
  onDownload,
  downloading,
  filtered,
}: {
  data: DailyRegisterData;
  /** Open the person's day (the Attendance Console's day panel). */
  onPick?: (row: DailyRegisterData['rows'][number]) => void;
  onPrev: () => void;
  onNext: () => void;
  onDownload: () => void;
  downloading: boolean;
  filtered: boolean;
}) {
  const [k, setK] = useState<string>('all');
  const term = useTermProps();
  const rows = data.rows.filter((r) => (k === 'all' ? true : k === 'in' ? inTile(r.status) : r.status === k));
  const shifts = data.shifts.length ? `Shifts ${data.shifts.join(' and ')}` : 'Shifts as set on each record';
  const none = filtered ? NO_MATCH : NOT_PROCESSED;

  return (
    <section className={cx('card', 'mt')}>
      <div className={cx('ch')}>
        <h3>
          Daily register <Info tip="One row per person for the chosen day: status, every session (punch-in to punch-out) and hours worked." />
        </h3>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {data.canExport && (
            <Link href="/attendance/import" className={cx('btn')}>Imports</Link>
          )}
          {data.canExport && (
            <button type="button" className={cx('dl')} onClick={onDownload} disabled={downloading || !data.processed}>
              <IconDownload />
              {downloading ? 'Preparing…' : 'Download Excel'}
            </button>
          )}
        </div>
      </div>
      <div className={cx('bar2')}>
        <div className={cx('stp')}>
          <button type="button" className={cx('ib')} aria-label="Previous" onClick={onPrev}><IconPrev /></button>
          <b>{weekdayDate(data.date)}</b>
          <button type="button" className={cx('ib')} aria-label="Next" disabled={data.date >= data.today} onClick={onNext}><IconNext /></button>
        </div>
        {data.live && <span className={cx('live')}>Live</span>}
        <span className={cx('sub')} style={{ fontSize: 12, color: 'var(--muted)' }}>{shifts}</span>
      </div>
      {!data.processed ? (
        <Empty text={none} h={200} />
      ) : (
        <>
          <div className={cx('tiles', 'tiles6')}>
            {data.offDay ? (
              <div className={cx('offday')}>{longWeekday(data.date)} is a weekly off or holiday. Nobody is expected.</div>
            ) : (
              data.tiles.map((t) => (
                <button key={t.key} type="button" className={cx('tile', k === t.key && 'on', (t.key === 'ab' || t.key === 'mp') && 'al')} aria-pressed={k === t.key} onClick={() => setK(k === t.key ? 'all' : t.key)}>
                  <small {...term(t.label)}>{t.label}</small>
                  <b className={cx('num')}>{t.count}</b>
                  <em>{t.key === 'all' ? `${data.offCount} off today` : t.vsYesterday == null ? DASH : signed(t.vsYesterday)}</em>
                </button>
              ))
            )}
          </div>
          <div className={cx('tw')}>
            <table className={cx('dTab')}>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Department</th>
                  <th>Shift</th>
                  <th>Status</th>
                  <th className={cx('n')}>First in</th>
                  <th className={cx('n')}>Last out</th>
                  <th className={cx('n')}>Sessions</th>
                  <th>Session times</th>
                  <th className={cx('n')}>Worked</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.personId}>
                    <td>
                      <div className={cx('who')}>
                        <i>{initials(r.name)}</i>
                        <span>{onPick ? <button type="button" className={cx('lnk')} onClick={() => onPick(r)} aria-label={`Open ${r.name}'s day`}><b>{r.name}</b></button> : <b>{r.name}</b>}<small>{r.employeeCode ?? DASH}</small></span>
                      </div>
                    </td>
                    <td>{r.department}</td>
                    <td className={cx('num')}>{r.shift ?? DASH}</td>
                    <td><span {...term(r.status === 'off' ? r.note : DST[r.status][0], cx('pill'))} style={{ ['--c' as string]: DST[r.status][1] }}>{r.status === 'off' ? r.note : DST[r.status][0]}</span></td>
                    <td className={cx('n')}>{r.firstIn ?? DASH}</td>
                    <td className={cx('n')}>{r.lastOut ?? (r.stillIn ? 'Still in' : DASH)}</td>
                    <td className={cx('n')}>{r.sessions.length || DASH}</td>
                    <td className={cx('num')} style={{ whiteSpace: 'nowrap' }}>
                      {r.sessions.length ? r.sessions.map((x, i) => <span key={i} className={cx('ss')}>{x.start}–{x.end ?? '…'}</span>) : DASH}
                    </td>
                    <td className={cx('n')}>{r.workedMinutes ? hm(r.workedMinutes) : DASH}</td>
                    <td>{r.status === 'off' ? '' : r.note}</td>
                  </tr>
                ))}
                <tr>
                  <td colSpan={10} style={{ color: 'var(--faint)' }}>
                    {rows.length} of {data.rows.length} people · {data.live ? 'live, updates as people punch' : 'final for this day'} · sessions = each punch-in to punch-out
                    {data.notRecorded > 0 && ` · ${data.notRecorded} ${data.notRecorded === 1 ? 'person has' : 'people have'} no record for this day`}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
