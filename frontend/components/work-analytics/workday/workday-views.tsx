'use client';

// Needs attention and Workday by person: ports of the owner's design. Rows,
// counts, totals and reasons come from the server; the browser only filters
// the rows it already has (tiles, toggles), orders the review rows by name as
// the design does, and draws them. Starting, ending and correcting a workday
// stay in the existing screens.
import { useState } from 'react';
import { ChartCard } from '@/components/hr-management/people/people-charts';
import { IconDownload } from '@/components/hr-management/people/people-ui';
import { DASH, HRS, IN, dash } from '../tickets/tickets-query';
import type { AutoClosedPage, NeedsReviewKind, NeedsReviewRow, WorkdayAttentionData, WorkdayPeopleData, WorkdayPeopleTotals } from './workday-types';
import { HOW_LABEL, NOW_COLOR, NOW_LABEL, dayLabel, hm, reviewDetail } from './workday-query';
import { Who, wx } from './workday-ui';

const emptyRow = (cols: number, text: string) => (
  <tr><td colSpan={cols} style={{ textAlign: 'center', color: 'var(--muted)', padding: 18 }}>{text}</td></tr>
);

// ── Needs attention ─────────────────────────────────────────────────────────
type TileKey = 'all' | NeedsReviewKind;
const KINDS: Array<[TileKey, string]> = [
  ['all', 'All'],
  ['openFromEarlierDay', 'Open from an earlier day'],
  ['over16Hours', 'Over 16 hours'],
  ['endBeforeStart', 'End before start'],
];
const KIND_LABEL: Record<NeedsReviewKind, string> = { openFromEarlierDay: 'Open from an earlier day', over16Hours: 'Over 16 hours', endBeforeStart: 'End before start' };

/** Needs review rows A to Z by person, as the design lists them (the server sends them by kind). */
export const byPerson = (rows: NeedsReviewRow[]) => [...rows].sort((a, b) => a.person.localeCompare(b.person));

export function WorkdayAttention({ data, timeZone, onPage }: { data: WorkdayAttentionData; timeZone?: string; onPage?: (page: number) => void }) {
  const [tile, setTile] = useState<TileKey>('all');
  const all = data.needsReview;
  const count = (k: TileKey) => (k === 'all' ? all.length : all.filter((r) => r.kind === k).length);
  const shown = byPerson(all.filter((r) => tile === 'all' || r.kind === tile));
  return (
    <>
      <ChartCard className={wx('mt')} title="Needs review" info="Workdays the app marks for review. Live list, whatever dates are picked. Tap a tile to show only those rows." right={<span className={wx('live')}>Live</span>}>
        <div className={wx('tiles', 't5')}>
          {KINDS.map(([k, label]) => (
            <button key={k} type="button" className={wx('tile', tile === k && 'on')} aria-pressed={tile === k} onClick={() => setTile(tile === k && k !== 'all' ? 'all' : k)}>
              <small>{label}</small>
              <b className={wx('num')}>{count(k)}</b>
            </button>
          ))}
        </div>
        <div className={wx('tw')}>
          <table className={wx('wd')}>
            <thead><tr><th>Kind</th><th>Person</th><th>Department</th><th>Day</th><th>Detail</th></tr></thead>
            <tbody>
              {shown.length === 0 && emptyRow(5, 'No workday needs review for these filters')}
              {shown.map((r, i) => (
                <tr key={`${r.kind}-${r.userId}-${r.day}-${i}`}>
                  <td><span className={wx('kd', r.kind === 'openFromEarlierDay' ? 'd' : 'g')}>{KIND_LABEL[r.kind]}</span></td>
                  <td><Who name={r.person} lead={r.isTeamLead} /></td>
                  <td>{r.department ?? DASH}</td>
                  <td>{dayLabel(r.day)}</td>
                  <td style={{ whiteSpace: 'normal', minWidth: 220 }}>{reviewDetail(r, timeZone)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className={wx('scale')}>The app cannot save a workday that ends before it starts, so that count should always be 0. It is checked anyway.</div>
      </ChartCard>
      <AutoClosedList list={data.autoClosed} onPage={onPage} />
    </>
  );
}

function AutoClosedList({ list, onPage }: { list: AutoClosedPage; onPage?: (page: number) => void }) {
  const first = (list.page - 1) * list.pageSize + 1;
  const last = first + list.rows.length - 1;
  return (
    <ChartCard className={wx('mt')} title="Auto-closed workdays" info="Workdays the system ended in the dates picked, newest first. Their hours are kept apart from workday hours." right={<span className={wx('sub')}>In the dates picked · newest first</span>}>
      <div className={wx('tw')}>
        <table className={wx('wd')} style={{ minWidth: 820 }}>
          <thead><tr><th>Person</th><th>Department</th><th>Day</th><th>How it closed</th><th className={wx('n')}>Hours recorded</th></tr></thead>
          <tbody>
            {list.total === 0 && emptyRow(5, 'No auto-closed workdays for these filters')}
            {list.rows.map((r, i) => (
              <tr key={`${r.userId}-${r.day}-${i}`}>
                <td><Who name={r.person} lead={r.isTeamLead} /></td>
                <td>{r.department ?? DASH}</td>
                <td>{dayLabel(r.day)}</td>
                <td><span className={wx('kd', 'g')}>{HOW_LABEL[r.how]}</span></td>
                <td className={wx('n')}>{hm(r.minutes)}</td>
              </tr>
            ))}
            {list.total > 0 && (
              <tr>
                <td colSpan={5} style={{ color: 'var(--faint)' }}>
                  <div className={wx('pg')} style={{ marginTop: 0 }}>
                    Showing {first}–{last} of {IN(list.total)}
                    {list.pages > 1 && (
                      <span>
                        <button type="button" className={wx('btn')} disabled={list.page <= 1} onClick={() => onPage?.(list.page - 1)}>Newer</button>
                        <button type="button" className={wx('btn')} disabled={list.page >= list.pages} onClick={() => onPage?.(list.page + 1)}>Older</button>
                      </span>
                    )}
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </ChartCard>
  );
}

// ── Workday by person ───────────────────────────────────────────────────────
function Z({ v }: { v: number | null }) {
  if (v == null) return <>{DASH}</>;
  return v ? <>{IN(v)}</> : <span className={wx('zero')}>0</span>;
}

function TotalRow({ t, of }: { t: WorkdayPeopleTotals; of: number }) {
  return (
    <tr className={wx('tot')}>
      <td colSpan={2}>{t.people} of {of} people</td>
      <td className={wx('n')}>{dash(t.workdays)}</td>
      <td className={wx('n')}>{dash(t.hours, HRS)}</td>
      <td className={wx('n')}>{hm(t.averageWorkdayMinutes)}</td>
      <td className={wx('n')}>{dash(t.meetingHours, HRS)}</td>
      <td className={wx('n')}>{dash(t.breakHours, HRS)}</td>
      <td className={wx('n')}>{dash(t.autoClosed)}</td>
      <td />
      <td />
    </tr>
  );
}

export function WorkdayPeople({ data, onCsv, csvBusy, csvError }: { data: WorkdayPeopleData; onCsv?: () => void; csvBusy?: boolean; csvError?: boolean }) {
  const [mode, setMode] = useState<'att' | 'all'>('att');
  const all = data.rows;
  const att = all.filter((r) => r.reasons.length > 0);
  const rows = mode === 'att' ? att : all;
  return (
    <ChartCard
      className={wx('mt')}
      title="Workday by person"
      info="One row per person, A to Z, for the dates picked. Now is the live state. No rankings."
      right={
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className={wx('tg')} role="tablist" aria-label="Which people">
            <button type="button" role="tab" aria-selected={mode === 'att'} className={wx(mode === 'att' && 'on')} onClick={() => setMode('att')}>
              Needs attention <span className={wx('num')}>{att.length}</span>
            </button>
            <button type="button" role="tab" aria-selected={mode === 'all'} className={wx(mode === 'all' && 'on')} onClick={() => setMode('all')}>
              Everyone <span className={wx('num')}>{all.length}</span>
            </button>
          </div>
          <button type="button" className={wx('dl')} onClick={onCsv} disabled={csvBusy} aria-label="Download the list as CSV">
            <IconDownload />
            {csvBusy ? 'Preparing…' : 'CSV'}
          </button>
        </div>
      }
    >
      {csvError && <p className={wx('err')} role="alert">The file could not be prepared. Try again.</p>}
      <div className={wx('tw')}>
        <table className={wx('wd')} style={{ minWidth: 1040 }}>
          <thead>
            <tr>
              <th>Person</th><th>Department</th><th className={wx('n')}>Workdays</th><th className={wx('n')}>Workday hours</th><th className={wx('n')}>Average workday</th>
              <th className={wx('n')}>Meeting hours</th><th className={wx('n')}>Break hours</th><th className={wx('n')}>Auto-closed</th><th>Now</th><th>Needs a look</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && emptyRow(10, 'No one needs a look for these filters')}
            {rows.map((r) => (
              <tr key={r.userId}>
                <td><Who name={r.name} lead={r.isTeamLead} /></td>
                <td>{r.department ?? DASH}</td>
                <td className={wx('n')}>{dash(r.workdays)}</td>
                <td className={wx('n')}>{dash(r.hours, HRS)}</td>
                <td className={wx('n')}>{hm(r.averageWorkdayMinutes)}</td>
                <td className={wx('n')}>{dash(r.meetingHours, HRS)}</td>
                <td className={wx('n')}>{dash(r.breakHours, HRS)}</td>
                <td className={wx('n')}><Z v={r.autoClosed} /></td>
                <td>{r.now ? <span className={wx('stp')} style={{ ['--c' as string]: NOW_COLOR[r.now] }}>{NOW_LABEL[r.now]}</span> : DASH}</td>
                <td style={{ whiteSpace: 'normal', minWidth: 170 }}>
                  {r.reasons.length === 0 ? DASH : r.reasons.map((w, i) => <span key={w}>{i > 0 && ' '}<span className={wx('why')}>{w}</span></span>)}
                </td>
              </tr>
            ))}
            <TotalRow t={mode === 'att' ? data.totals.needsAttention : data.totals.everyone} of={all.length} />
          </tbody>
        </table>
      </div>
      <div className={wx('scale')}>
        Needs attention = 3 or more auto-closed workdays in the dates, or a workday that needs review now. Hours on this list leave out auto-closed workdays and workdays that need review <span className={wx('tc')}>To confirm</span>
      </div>
    </ChartCard>
  );
}
