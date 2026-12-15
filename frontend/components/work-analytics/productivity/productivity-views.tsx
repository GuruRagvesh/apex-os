'use client';

// Recording gaps and Coverage by person: ports of the owner's design. Rows,
// counts, totals and reasons come from the server; the browser only filters
// the rows it already has (the people toggle), rounds minutes for display and
// draws. The gaps list is paged on the server (25 a page).
import { useState } from 'react';
import { ChartCard } from '@/components/hr-management/people/people-charts';
import { IconDownload } from '@/components/hr-management/people/people-ui';
import { DASH, IN } from '../tickets/tickets-query';
import { Who } from '../workday/workday-ui';
import { dayLabel } from '../workday/workday-query';
import type { GapKind, ProductivityGapsData, ProductivityPeopleData, ProductivityPeopleTotals } from './productivity-types';
import { GAP_LABEL, gapDetail, gapTone, hoursOf, opensWorkday, pct, type GapsPick } from './productivity-query';
import { px } from './productivity-ui';

const emptyRow = (cols: number, text: string) => (
  <tr><td colSpan={cols} style={{ textAlign: 'center', color: 'var(--muted)', padding: 18 }}>{text}</td></tr>
);

// ── Recording gaps ──────────────────────────────────────────────────────────
const TILES: Array<[GapKind | 'all', string]> = [
  ['all', 'All'],
  ['noTicketWork', GAP_LABEL.noTicketWork],
  ['noWorkday', GAP_LABEL.noWorkday],
  ['overlappingTimers', GAP_LABEL.overlappingTimers],
  ['outsideWorkday', GAP_LABEL.outsideWorkday],
  ['longTimer', GAP_LABEL.longTimer],
  ['autoClosed', GAP_LABEL.autoClosed],
];

export function ProductivityGaps({ data, pick, onPick }: { data: ProductivityGapsData; pick: GapsPick; onPick: (p: GapsPick) => void }) {
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const first = data.total === 0 ? 0 : (data.page - 1) * data.pageSize + 1;
  const last = Math.min(data.total, data.page * data.pageSize);
  return (
    <ChartCard
      className={px('mt')}
      title="Recording gaps"
      info="Days in the dates picked where the workday and the ticket timers do not agree. Tap a tile to show only those rows. Newest first."
      right={<span className={px('sub')}>In the dates picked · newest first</span>}
    >
      <div className={px('tiles', 't7')}>
        {TILES.map(([k, label]) => (
          <button
            key={k}
            type="button"
            className={px('tile', pick.kind === k && 'on')}
            aria-pressed={pick.kind === k}
            onClick={() => onPick({ kind: pick.kind === k && k !== 'all' ? 'all' : k, page: 1 })}
          >
            <small>{label}</small>
            <b className={px('num')}>{IN(data.counts[k])}</b>
          </button>
        ))}
      </div>
      <div className={px('tw')}>
        <table className={px('wd', 'gt')} style={{ minWidth: 900 }}>
          <thead><tr><th>Kind</th><th>Person</th><th>Department</th><th>Day</th><th>Detail</th><th /></tr></thead>
          <tbody>
            {data.rows.length === 0 && emptyRow(6, 'No recording gaps for these filters')}
            {data.rows.map((g, i) => (
              <tr key={`${g.kind}-${g.userId}-${g.day}-${i}`}>
                <td><span className={px('kd', gapTone(g.kind))}>{GAP_LABEL[g.kind]}</span></td>
                <td><Who name={g.person} lead={g.isTeamLead} /></td>
                <td>{g.department ?? DASH}</td>
                <td>{dayLabel(g.day)}</td>
                <td style={{ whiteSpace: 'normal', minWidth: 240 }}>{gapDetail(g)}</td>
                <td>
                  {/* No screen opens one person's workday or timers for a day yet: greyed out, not clickable (design v3.2). */}
                  <span className={px('olk', 'soon')} title="Coming soon" aria-label={`${opensWorkday(g.kind) ? 'Open workday' : 'Open timers'}, coming soon`}>
                    {opensWorkday(g.kind) ? 'Open workday' : 'Open timers'} ›
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.total > data.pageSize && (
        <div className={px('pg')} aria-label="Pages">
          <span>{IN(first)}–{IN(last)} of {IN(data.total)}</span>
          <button type="button" disabled={data.page <= 1} onClick={() => onPick({ ...pick, page: data.page - 1 })}>Newer</button>
          <button type="button" disabled={data.page >= pages} onClick={() => onPick({ ...pick, page: data.page + 1 })}>Older</button>
        </div>
      )}
    </ChartCard>
  );
}

// ── Coverage by person ──────────────────────────────────────────────────────
function Z({ v }: { v: number }) {
  return v ? <>{IN(v)}</> : <span className={px('zero')}>0</span>;
}

function TotalRow({ t, of }: { t: ProductivityPeopleTotals; of: number }) {
  return (
    <tr className={px('tot')}>
      <td colSpan={2}>{t.people} of {of} people</td>
      <td className={px('n')}>{IN(t.daysCompared)}</td>
      <td className={px('n')}>{hoursOf(t.comparableMinutes)}</td>
      <td className={px('n')}>{hoursOf(t.matchedMinutes)}</td>
      <td>{pct(t.coverage.value)}</td>
      <td className={px('n')}>{hoursOf(t.unmatchedMinutes)}</td>
      <td className={px('n')}>{IN(t.daysNoTicketWork)}</td>
      <td className={px('n')}>{hoursOf(t.overlapMinutes)}</td>
      <td className={px('n')}>{IN(t.daysLeftOut)}</td>
      <td />
    </tr>
  );
}

export function ProductivityPeople({ data, onCsv, csvBusy, csvError }: { data: ProductivityPeopleData; onCsv?: () => void; csvBusy?: boolean; csvError?: boolean }) {
  const [mode, setMode] = useState<'att' | 'all'>('att');
  const all = data.rows;
  const att = all.filter((r) => r.reasons.length > 0);
  const rows = mode === 'att' ? att : all;
  return (
    <ChartCard
      className={px('mt')}
      title="Coverage by person"
      info="One row per person, A to Z, for the dates picked. No rankings."
      right={
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className={px('tg')} role="tablist" aria-label="Which people">
            <button type="button" role="tab" aria-selected={mode === 'att'} className={px(mode === 'att' && 'on')} onClick={() => setMode('att')}>
              Needs attention <span className={px('num')}>{att.length}</span>
            </button>
            <button type="button" role="tab" aria-selected={mode === 'all'} className={px(mode === 'all' && 'on')} onClick={() => setMode('all')}>
              Everyone <span className={px('num')}>{all.length}</span>
            </button>
          </div>
          <button type="button" className={px('dl')} onClick={onCsv} disabled={csvBusy} aria-label="Download the list as CSV">
            <IconDownload />
            {csvBusy ? 'Preparing…' : 'CSV'}
          </button>
        </div>
      }
    >
      {csvError && <p className={px('err')} role="alert">The file could not be prepared. Try again.</p>}
      <div className={px('tw')}>
        <table className={px('wd')} style={{ minWidth: 1040 }}>
          <thead>
            <tr>
              <th>Person</th><th>Department</th><th className={px('n')}>Comparable days</th><th className={px('n')}>Comparable hours</th><th className={px('n')}>Matched hours</th>
              <th>Work coverage</th><th className={px('n')}>Unmatched hours</th><th className={px('n')}>Days no ticket work</th><th className={px('n')}>Timer overlap (h)</th>
              <th className={px('n')}>Days left out</th><th>Needs a look</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && emptyRow(11, 'No one needs a look for these filters')}
            {rows.map((r) =>
              r.comparableMinutes > 0 ? (
                <tr key={r.userId}>
                  <td><Who name={r.name} lead={r.isTeamLead} /></td>
                  <td>{r.department ?? DASH}</td>
                  <td className={px('n')}>{IN(r.daysCompared)}</td>
                  <td className={px('n')}>{hoursOf(r.comparableMinutes)}</td>
                  <td className={px('n')}>{hoursOf(r.matchedMinutes)}</td>
                  <td>
                    <span className={px('pbar')} style={{ width: 60, height: 6, display: 'inline-block', verticalAlign: 'middle', marginRight: 8 }}>
                      <i style={{ width: `${r.coverage.value ?? 0}%`, background: 'var(--s2)' }} />
                    </span>
                    <b>{pct(r.coverage.value)}</b>
                  </td>
                  <td className={px('n')}>{hoursOf(r.unmatchedMinutes)}</td>
                  <td className={px('n')}><Z v={r.daysNoTicketWork} /></td>
                  <td className={px('n')}><Z v={Math.round(r.overlapMinutes / 60)} /></td>
                  <td className={px('n')}><Z v={r.daysLeftOut} /></td>
                  <td style={{ whiteSpace: 'normal', minWidth: 170 }}>
                    {r.reasons.length === 0 ? DASH : r.reasons.map((w, i) => <span key={w}>{i > 0 && ' '}<span className={px('why')}>{w}</span></span>)}
                  </td>
                </tr>
              ) : (
                <tr key={r.userId}>
                  <td><Who name={r.name} lead={r.isTeamLead} /></td>
                  <td>{r.department ?? DASH}</td>
                  <td className={px('n')} colSpan={8} style={{ textAlign: 'left', color: 'var(--muted)' }}>No comparable days in these dates</td>
                  <td>{r.reasons.length === 0 ? DASH : r.reasons.map((w, i) => <span key={w}>{i > 0 && ' '}<span className={px('why')}>{w}</span></span>)}</td>
                </tr>
              ),
            )}
            <TotalRow t={mode === 'att' ? data.totals.needsAttention : data.totals.everyone} of={all.length} />
          </tbody>
        </table>
      </div>
      <div className={px('scale')}>
        Needs attention = 5 or more days with no ticket work, more than 5 hours of timer overlap, or 5 or more days left out, in the dates picked <span className={px('tc')}>To confirm</span>
      </div>
    </ChartCard>
  );
}
