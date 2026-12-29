'use client';

// Daily register: one row per person with a stored record for the day, and
// every session. Files come in through Import sheet and go out through Export
// sheet, above the page. Removed by the owner: the PDF button, the work-from-home tile and
// the "Where" column.
import { useState, type ReactNode } from 'react';
import { Eye, Pencil, Trash2 } from 'lucide-react';
import type { AttentionKey, DailyAttention, DailyRegisterData, DailyStatus } from './attendance-types';
import { DASH, Empty, NOT_PROCESSED, NO_MATCH, LeftButton, cx, hm, initials, longWeekday, useTermProps, weekdayDate } from './attendance-ui';
import type { EditTarget } from './register-edit';
import { NumberButton, RowMenu } from './row-menu';
import { Info, IconNext, IconPrev } from '../people/people-ui';

const DST: Record<DailyStatus, [string, string]> = {
  in: ['In', 'var(--s2)'],
  lt: ['Late', 'var(--s4)'],
  lv: ['On leave', 'var(--s5)'],
  ab: ['No-show', 'var(--alert)'],
  mp: ['Missing punch-out', 'var(--alert)'],
  off: ['Weekly off', 'var(--s6)'],
  chk: ['To check', 'var(--s4)'],
};
/** Lines that filter the table to their people. */
const FILTERS: AttentionKey[] = ['needsReview', 'missingOut', 'missingPunch', 'outsideGeofence'];
/** Lines with a card of their own in the row above. */
const CARDS: AttentionKey[] = ['missingOut', 'missingPunch', 'corrections'];

/**
 * What else to look at on this day ("Needs attention" for HR and admins, "Your
 * actions" for managers and team leads): only lines with someone in them, so
 * most days show nothing. "Setup incomplete" was removed by the owner.
 */
export function AttentionPanel({
  attention,
  cards,
  active,
  onFilter,
  onCorrections,
}: {
  attention: DailyAttention;
  /** The cards are on the page: leave out the lines they show. */
  cards: boolean;
  active: AttentionKey | null;
  onFilter: (key: AttentionKey | null) => void;
  onCorrections?: () => void;
}) {
  const [showNames, setShowNames] = useState(false);
  const shown = attention.lines.filter((l) => l.count && l.key !== 'setup' && !(cards && CARDS.includes(l.key)));
  if (!shown.length) return null;
  const notRecorded = shown.find((l) => l.key === 'notRecorded');
  return (
    <div className={cx('attn')} role="region" aria-label={attention.title}>
      <ul>
        {shown.map((l) => {
          const names = l.key === 'notRecorded';
          const filter = FILTERS.includes(l.key);
          const click = filter ? () => onFilter(active === l.key ? null : l.key) : names ? () => setShowNames(!showNames) : onCorrections;
          const body = <><span>{l.label}</span><b className={cx('num')}>{l.count}</b></>;
          return (
            <li key={l.key}>
              {click ? (
                <button type="button" className={cx('attnL', (filter ? active === l.key : names && showNames) && 'on')} aria-pressed={filter ? active === l.key : undefined} aria-expanded={names ? showNames : undefined} onClick={click}>{body}</button>
              ) : <span className={cx('attnL')}>{body}</span>}
            </li>
          );
        })}
      </ul>
      {showNames && notRecorded && notRecorded.names.length > 0 && <p className={cx('attnN')}>No record yet: {notRecorded.names.join(', ')}</p>}
    </div>
  );
}

const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)} vs yesterday`;
const inTile = (s: DailyStatus) => s === 'in' || s === 'lt' || s === 'mp';

export function AttendanceDaily({
  data,
  left,
  onLeft,
  onPick,
  onEdit,
  onPrev,
  onNext,
  filtered,
  onCorrections,
}: {
  data: DailyRegisterData;
  /** Only the people who have left are shown. */
  left?: boolean;
  onLeft?: (on: boolean) => void;
  /** Open the person's day (the Attendance Console's day panel). */
  onPick?: (row: DailyRegisterData['rows'][number]) => void;
  /** HR and admins: edit or delete the person's day. */
  onEdit?: (target: EditTarget) => void;
  onPrev: () => void;
  onNext: () => void;
  filtered: boolean;
  /** "Corrections waiting": open the requests view on corrections waiting. */
  onCorrections?: () => void;
}) {
  const [k, setK] = useState<string>('all');
  const [att, setAtt] = useState<AttentionKey | null>(null);
  const term = useTermProps();
  const attIds = att ? new Set(data.attention?.lines.find((l) => l.key === att)?.personIds ?? []) : null;
  const rows = data.rows.filter((r) => (attIds ? attIds.has(r.personId) : k === 'all' ? true : k === 'in' ? inTile(r.status) : r.status === k));
  const shifts = data.shifts.length ? `Shifts ${data.shifts.join(' and ')}` : 'Shifts as set on each record';
  const line = (key: AttentionKey) => data.attention?.lines.find((l) => l.key === key);
  const out = data.tiles.find((t) => t.key === 'mp')?.count ?? 0;
  const pick = (tile: string, key: AttentionKey | null = null) => {
    setK(tile);
    setAtt(key);
  };
  const others = (cards: boolean) => data.attention && <AttentionPanel attention={data.attention} cards={cards} active={att} onFilter={(key) => pick('all', key)} onCorrections={onCorrections} />;
  type Row = DailyRegisterData['rows'][number];
  const target = (r: Row, start: EditTarget['start']): EditTarget => ({ userId: r.personId, name: r.name, month: data.date.slice(0, 7), date: data.date, start });
  const cell = (r: Row, what: string, shown: ReactNode) => <NumberButton label={`${r.name}: ${what}`} onClick={onEdit && (() => onEdit(target(r, 'view')))}>{shown}</NumberButton>;
  const none = left ? 'No one who has left worked on this day' : filtered ? NO_MATCH : NOT_PROCESSED;

  return (
    <section className={cx('card', 'mt')}>
      <div className={cx('bar2', 'top')}>
        <div className={cx('stp')}>
          <h3 className={cx('ttl')}>Daily register <Info tip="One row per person for the chosen day: status, every session (punch-in to punch-out) and hours worked." /></h3>
          <button type="button" className={cx('ib')} aria-label="Previous" onClick={onPrev}><IconPrev /></button>
          <b>{weekdayDate(data.date)}</b>
          <button type="button" className={cx('ib')} aria-label="Next" disabled={data.date >= data.today} title={data.date >= data.today ? 'This is today: there are no later days yet' : undefined} onClick={onNext}><IconNext /></button>
        </div>
        {data.live && <span className={cx('live')}>Live</span>}
        <span className={cx('sub')} style={{ fontSize: 12, color: 'var(--muted)' }}>{shifts}</span>
        <LeftButton count={data.leftCount} on={left} onChange={onLeft} />
      </div>
      {!data.processed ? (
        <>
          {others(false)}
          <Empty text={none} h={200} />
        </>
      ) : (
        <>
          <div className={cx('tiles', 'tilesD')}>
            {data.offDay ? (
              <div className={cx('offday')}>{longWeekday(data.date)} is a weekly off or holiday. Nobody is expected.</div>
            ) : (
              <>
                {data.tiles.filter((t) => t.key !== 'mp').map((t) => (
                  <button key={t.key} type="button" className={cx('tile', !att && k === t.key && 'on', t.key === 'ab' && 'al')} aria-pressed={!att && k === t.key} onClick={() => pick(k === t.key ? 'all' : t.key)}>
                    <small {...term(t.label)}>{t.label}</small>
                    <b className={cx('num')}>{t.count}</b>
                    <em>{t.key === 'all' ? `${data.offCount} off today` : t.vsYesterday == null ? DASH : signed(t.vsYesterday)}</em>
                  </button>
                ))}
                <div className={cx('tile', 'two')} role="group" aria-label="Missing punch">
                  <small>Missing punch</small>
                  <span>
                    <button type="button" className={cx(att === 'missingPunch' && 'on')} aria-pressed={att === 'missingPunch'} aria-label={`Missing punch-in: ${line('missingPunch')?.count ?? 0}`} onClick={() => pick('all', att === 'missingPunch' ? null : 'missingPunch')}>
                      <b className={cx('num')}>{line('missingPunch')?.count ?? 0}</b><em>Punch in</em>
                    </button>
                    <button type="button" className={cx(!att && k === 'mp' && 'on')} aria-pressed={!att && k === 'mp'} aria-label={`Missing punch-out: ${out}`} onClick={() => pick(!att && k === 'mp' ? 'all' : 'mp')}>
                      <b className={cx('num')}>{out}</b><em>Punch out</em>
                    </button>
                  </span>
                </div>
                <button type="button" className={cx('tile')} disabled={!onCorrections} onClick={onCorrections}>
                  <small>Corrections waiting</small>
                  <b className={cx('num')}>{line('corrections')?.count ?? 0}</b>
                  <em>All dates</em>
                </button>
              </>
            )}
          </div>
          {others(!data.offDay)}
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
                  {onEdit && <th className={cx('actC')}>Action</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.personId}>
                    <td>
                      <div className={cx('who')}>
                        <i>{initials(r.name)}</i>
                        <span>{onPick ? <button type="button" className={cx('lnk')} onClick={() => onPick(r)} aria-label={`Open ${r.name}'s day`}><b>{r.name}</b></button> : <b>{r.name}</b>}<small>{r.employeeCode ?? DASH}{r.left ? ' · Left' : ''}</small></span>
                      </div>
                    </td>
                    <td>{r.department}</td>
                    <td className={cx('num')}>{r.shift ?? DASH}</td>
                    <td><span {...term(r.status === 'off' ? r.note : DST[r.status][0], cx('pill'))} style={{ ['--c' as string]: DST[r.status][1] }}>{r.status === 'off' ? r.note : DST[r.status][0]}</span></td>
                    <td className={cx('n')}>{cell(r, 'first in', r.firstIn ?? DASH)}</td>
                    <td className={cx('n')}>{cell(r, 'last out', r.lastOut ?? (r.stillIn ? 'Still in' : DASH))}</td>
                    <td className={cx('n')}>{r.sessions.length || DASH}</td>
                    <td className={cx('num')} style={{ whiteSpace: 'nowrap' }}>
                      {r.sessions.length ? r.sessions.map((x, i) => <span key={i} className={cx('ss')}>{x.start}–{x.end ?? '…'}</span>) : DASH}
                    </td>
                    <td className={cx('n')}>{cell(r, 'hours worked', r.workedMinutes ? hm(r.workedMinutes) : DASH)}</td>
                    <td>{r.status === 'off' ? '' : r.note}</td>
                    {onEdit && (
                      <td className={cx('actC')}>
                        <RowMenu
                          label={`Actions for ${r.name}`}
                          actions={[
                            { label: 'Edit', icon: <Pencil size={15} aria-hidden="true" />, onClick: () => onEdit(target(r, 'edit')) },
                            ...(onPick ? [{ label: 'Open the day', icon: <Eye size={15} aria-hidden="true" />, onClick: () => onPick(r) }] : []),
                            { label: 'Delete', icon: <Trash2 size={15} aria-hidden="true" />, danger: true, onClick: () => onEdit(target(r, 'delete')) },
                          ]}
                        />
                      </td>
                    )}
                  </tr>
                ))}
                <tr>
                  <td colSpan={onEdit ? 11 : 10} style={{ color: 'var(--faint)' }}>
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
