'use client';

// Team -> Today: the team table with its tiles, and Work needing attention.
// A port of the owner's design (docs/design/team/team.html). Rows, numbers and
// reasons come from the server; the browser only filters the rows it already
// has (tiles) and draws them. Approving, reassigning and correcting stay in
// the existing screens: the links open them.
import { useState } from 'react';
import Link from 'next/link';
import { ChartCard } from '@/components/hr-management/people/people-charts';
import { NOW_COLOR, NOW_LABEL } from '../workday/workday-query';
import { Who } from '../workday/workday-ui';
import type { TeamPersonRow, TeamReason, TeamTodayData } from './team-types';
import { ATTENDANCE, dayName, leaveWords, nameMatches, timeOfDay, tm } from './team-ui';

type TileKey = 'all' | 'no' | 'lv' | 'ns' | 'od' | 'r2';
const TILES: Array<[TileKey, string, (r: TeamPersonRow) => boolean]> = [
  ['all', 'Everyone', () => true],
  ['no', 'Not in yet', (r) => r.reasons.includes('notInYet')],
  ['lv', 'On leave', (r) => r.attendance === 'lv'],
  ['ns', 'No workday started', (r) => r.reasons.includes('noWorkday')],
  ['od', 'Has overdue work', (r) => r.overdue > 0],
  ['r2', 'Review over 2 days', (r) => r.reviewOverTwoDays > 0],
];
/** Tiles that turn red when anyone is on them: only an owner threshold (review over 2 days). */
const ALERT: TileKey[] = ['r2'];

const REASON: Record<TeamReason, (r: TeamPersonRow) => string> = {
  notInYet: () => 'not in yet, no leave',
  noWorkday: () => 'no workday started',
  overdue: (r) => `${r.overdue} overdue`,
  reviewOverTwoDays: () => 'review over 2 days',
};
const RED_REASONS: TeamReason[] = ['reviewOverTwoDays'];

const emptyRow = (cols: number, text: string) => (
  <tr><td colSpan={cols} style={{ textAlign: 'center', color: 'var(--muted)', padding: 18 }}>{text}</td></tr>
);

/** 0 in a faint grey; red only from Tickets' own level (3 or more overdue). */
function Z({ v, red }: { v: number; red?: boolean }) {
  if (!v) return <span style={{ color: 'var(--faint)' }}>0</span>;
  return red ? <b style={{ color: 'var(--alert)' }}>{v}</b> : <>{v}</>;
}

function WorkdayCell({ row }: { row: TeamPersonRow }) {
  if (row.reasons.includes('noWorkday')) return <span className={tm('stp')} style={{ ['--c' as string]: 'var(--alert)' }}>Not started</span>;
  const now = row.workdayNow;
  if (!now || now === 'NO_WORKDAY_TODAY') return <>—</>;
  return <span className={tm('stp')} style={{ ['--c' as string]: NOW_COLOR[now] }}>{NOW_LABEL[now]}</span>;
}

export function TeamToday({ data, snapshotAt, timeZone, peopleInScope, canOpenWork, q = '' }: { data: TeamTodayData; snapshotAt: string; timeZone?: string; peopleInScope: number; canOpenWork: boolean; q?: string }) {
  const [tile, setTile] = useState<TileKey>('all');
  const rows = data.rows;
  const test = TILES.find(([k]) => k === tile)![2];
  // The tiles count the whole team; the search box narrows the rows shown, together with the tile picked.
  const shown = rows.filter((r) => test(r) && nameMatches(r.name, q));
  return (
    <>
      <ChartCard className={tm('mt')} title={`Team today · ${dayName(data.date)}`} info="Live. One row per person, A to Z. Tap a tile to show only those people." right={<span className={tm('live')}>Live</span>}>
        <div className={tm('rsub')}>Updated {timeOfDay(snapshotAt, timeZone)}</div>
        <div className={tm('tiles', 't6')}>
          {TILES.map(([k, label, f]) => {
            const count = rows.filter(f).length;
            return (
              <button key={k} type="button" className={tm('tile', tile === k && 'on', ALERT.includes(k) && count > 0 && 'al')} aria-pressed={tile === k} onClick={() => setTile(tile === k && k !== 'all' ? 'all' : k)}>
                <small>{label}</small>
                <b className={tm('num')}>{count}</b>
              </button>
            );
          })}
        </div>
        <div className={tm('tw')}>
          <table className={tm('tt')} style={{ minWidth: 1000 }}>
            <thead>
              <tr><th>Person</th><th>Department</th><th>Attendance today</th><th>Workday now</th><th className={tm('n')}>Open</th><th className={tm('n')}>Overdue</th><th className={tm('n')}>Waiting for review</th><th>Next leave</th><th>Needs a look</th><th /></tr>
            </thead>
            <tbody>
              {shown.length === 0 && emptyRow(10, rows.length ? 'No one matches' : peopleInScope === 0 ? 'No team is assigned to you' : 'No one in your team today')}
              {shown.map((r) => {
                const a = ATTENDANCE[r.attendance ?? 'none'];
                return (
                  <tr key={r.userId}>
                    <td><Who name={r.name} lead={r.isTeamLead} /></td>
                    <td>{r.department ?? '—'}</td>
                    <td>
                      {data.attendanceOn ? <span className={tm('kd', a.shade)}>{a.label}</span> : '—'}
                      {r.firstIn && (r.attendance === 'in' || r.attendance === 'lt' || r.attendance === 'mp') && <> <span className={tm('num')} style={{ color: 'var(--muted)', fontSize: 12 }}>{r.firstIn}</span></>}
                    </td>
                    <td><WorkdayCell row={r} /></td>
                    <td className={tm('n')}><Z v={r.open} /></td>
                    <td className={tm('n')}><Z v={r.overdue} red={r.reasons.includes('overdue')} /></td>
                    <td className={tm('n')}><Z v={r.waitingForReview} /></td>
                    <td>{leaveWords(r.nextLeave, data.date)}</td>
                    <td className={tm('wrap')} style={{ minWidth: 170 }}>
                      {r.reasons.length === 0 ? '—' : r.reasons.map((w) => <span key={w}><span className={tm('why', RED_REASONS.includes(w) && 'whyR')}>{REASON[w](r)}</span> </span>)}
                    </td>
                    <td>{canOpenWork ? <Link className={tm('olk')} href={`/analytics/work/tickets?person=${encodeURIComponent(r.userId)}#people`}>Open work ›</Link> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </ChartCard>

      <ChartCard className={tm('mt', 'oneLine')} title="Work needing attention" info="Overdue tickets and reviews waiting over 2 days in your team, oldest first. Read-only." right={<span className={tm('sub')}>Oldest first · read-only</span>}>
        <div className={tm('tw')}>
          <table className={tm('tt')} style={{ minWidth: 820 }}>
            <thead><tr><th>Kind</th><th>Ticket</th><th>Work</th><th>Person</th><th>Detail</th><th /></tr></thead>
            <tbody>
              {data.attention.length === 0 && emptyRow(6, 'No overdue work and no late reviews')}
              {data.attention.map((t) => (
                <tr key={`${t.kind}-${t.ticketId}`}>
                  <td><span className={tm('kd', t.kind === 'review' ? 'r' : 'd')}>{t.kind === 'review' ? 'Review over 2 days' : 'Overdue'}</span></td>
                  <td className={tm('num')}><b>{t.number}</b></td>
                  <td>{t.title}</td>
                  <td>{t.person ? <Who name={t.person} lead={t.isTeamLead} /> : 'Not assigned'}</td>
                  <td>{t.kind === 'review' ? `Waiting ${t.days} days · reviewer ${t.reviewer ?? 'not picked up yet'}` : `Due ${t.days} ${t.days === 1 ? 'day' : 'days'} ago`}</td>
                  <td><Link className={tm('olk')} href={`/tickets/${t.ticketId}`}>Open ticket ›</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>
    </>
  );
}
