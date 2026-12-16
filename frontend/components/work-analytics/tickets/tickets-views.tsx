'use client';

// Needs attention today, Work by person and Reviews waiting: ports of the
// owner's design. Rows, counts and reasons come from the server; the browser
// only filters the rows it already has (tiles, toggles) and draws them.
// Raising, approving and closing tickets stay in Tickets: "Open ticket" links there.
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ChartCard } from '@/components/hr-management/people/people-charts';
import { IconDownload } from '@/components/hr-management/people/people-ui';
import type { AttentionKind, AttentionRow, PersonRow, ReviewRow, TicketRef, TicketsAttentionData, TicketsPeopleData, TicketsReviewsData } from './tickets-types';
import { DASH, IN, STATUS_LABEL, dash, dayMonth } from './tickets-query';
import { initials, tx } from './tickets-ui';

const sm = { fontSize: 11, color: 'var(--muted)' } as const;
const emptyRow = (cols: number, text: string) => (
  <tr><td colSpan={cols} style={{ textAlign: 'center', color: 'var(--muted)', padding: 18 }}>{text}</td></tr>
);
const moreRow = (cols: number, shown: number, total: number) =>
  total > shown ? <tr><td colSpan={cols} style={{ color: 'var(--faint)' }}>Showing {shown} of {total}</td></tr> : null;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function TicketCell({ t }: { t: TicketRef }) {
  return (
    <>
      <b>{t.number}</b>
      <div style={sm}>{t.title}{t.workType ? ` · ${t.workType}` : ''}</div>
    </>
  );
}

function OpenTicket({ t }: { t: TicketRef }) {
  return <Link className={tx('afb')} href={`/tickets/${t.id}`}>Open ticket</Link>;
}

function Tile({ label, value, on, al, onClick, note }: { label: string; value: ReactNode; on?: boolean; al?: boolean; onClick?: () => void; note?: string }) {
  const body = (
    <>
      <small>{label}</small>
      <b className={tx('num')}>{value}</b>
      {note && <em>{note}</em>}
    </>
  );
  return onClick ? (
    <button type="button" className={tx('tile', on && 'on', al && 'al')} aria-pressed={!!on} onClick={onClick}>{body}</button>
  ) : (
    <div className={tx('tile', al && 'al', 'still')}>{body}</div>
  );
}

// ── Needs attention today ───────────────────────────────────────────────────
type TileKey = 'all' | AttentionKind;
const KINDS: Array<[TileKey, string]> = [
  ['all', 'All'],
  ['overdue', 'Overdue'],
  ['review', 'Review over 2 days'],
  ['longTimer', 'Timer over 10 hours'],
  ['noTicketWork', 'Workday started, no ticket timer'],
];
const KIND_PILL: Record<AttentionKind, [string, string]> = {
  overdue: ['Overdue', 'var(--alert)'],
  review: ['Review over 2 days', 'var(--s4)'],
  longTimer: ['Timer over 10 hours', 'var(--s2)'],
  noTicketWork: ['No ticket timer', 'var(--s5)'],
};

/** The Detail column, as the design builds it from the row. */
export function attentionDetail(r: AttentionRow, timeZone?: string): string {
  switch (r.kind) {
    case 'overdue': {
      const late = r.daysLate ?? 0;
      return `Due ${dayMonth(r.dueAt, timeZone)} · ${plural(late, 'day')} late${r.status ? ` · ${STATUS_LABEL[r.status]}` : ''}`;
    }
    case 'review':
      return `${r.doneBy ? `${r.doneBy}'s ticket` : 'Ticket'} · waiting ${plural(r.waitingDays ?? 0, 'day')}`;
    case 'longTimer':
      return r.running
        ? `Timer running ${dash(r.timerHours, (h) => h.toFixed(1))} h since ${dayMonth(r.timerStartedAt, timeZone)}`
        : `Timer ran ${dash(r.timerHours, (h) => h.toFixed(1))} h on ${dayMonth(r.timerStartedAt, timeZone)}`;
    case 'noTicketWork':
      return 'Workday started today · no ticket timer';
  }
}

export function TicketsAttention({ data, timeZone }: { data: TicketsAttentionData; timeZone?: string }) {
  const [tile, setTile] = useState<TileKey>('all');
  const rows = data.rows;
  const count = (k: TileKey) => (k === 'all' ? rows.length : rows.filter((r) => r.kind === k).length);
  const shown = rows.filter((r) => tile === 'all' || r.kind === tile);
  const MAX = 60;
  return (
    <ChartCard className={tx('mt')} title="Needs attention today" info="Live list for today, whatever dates are picked. Tap a tile to show only those rows." right={<span className={tx('live')}>Live</span>}>
      <div className={tx('tiles', 't5')}>
        {KINDS.map(([k, label]) => (
          <Tile key={k} label={label} value={count(k)} on={tile === k} al={k !== 'all' && count(k) > 0} onClick={() => setTile(tile === k && k !== 'all' ? 'all' : k)} />
        ))}
      </div>
      <div className={tx('tw')}>
        <table className={tx('nw')}>
          <thead><tr><th>Kind</th><th>Ticket</th><th>Person</th><th>Department</th><th>Detail</th><th /></tr></thead>
          <tbody>
            {shown.length === 0 && emptyRow(6, 'Nothing needs attention')}
            {shown.slice(0, MAX).map((r, i) => (
              <tr key={`${r.kind}-${r.ticket?.id ?? r.person}-${i}`}>
                <td><span className={tx('kpill')} style={{ ['--c' as string]: KIND_PILL[r.kind][1] }}>{KIND_PILL[r.kind][0]}</span></td>
                <td>{r.ticket ? <TicketCell t={r.ticket} /> : DASH}</td>
                <td>
                  <b>{r.person ?? (r.kind === 'review' ? 'Not picked up yet' : DASH)}</b>
                  {r.kind === 'review' && <div style={sm}>reviewer</div>}
                </td>
                <td>{r.department ?? DASH}</td>
                <td>{attentionDetail(r, timeZone)}</td>
                <td>{r.ticket && <OpenTicket t={r.ticket} />}</td>
              </tr>
            ))}
            {moreRow(6, Math.min(MAX, shown.length), shown.length)}
          </tbody>
        </table>
      </div>
    </ChartCard>
  );
}

// ── Work by person ──────────────────────────────────────────────────────────
function Z({ v, red }: { v: number; red?: boolean }) {
  if (!v) return <span className={tx('zero')}>0</span>;
  return red ? <b className={tx('red')}>{IN(v)}</b> : <>{IN(v)}</>;
}

const sum = (rows: PersonRow[], f: (r: PersonRow) => number) => rows.reduce((s, r) => s + f(r), 0);

/** The number cells of a total row (hours to self-approved, then the two text columns). */
function SumCells({ rows }: { rows: PersonRow[] }) {
  const hours = rows.filter((r) => r.hours != null);
  return (
    <>
      <td className={tx('n')}>{hours.length ? IN(Math.round(sum(hours, (r) => r.hours!) * 10) / 10) : DASH}</td>
      <td className={tx('n')}>{IN(sum(rows, (r) => r.finished))}</td>
      <td className={tx('n')}>{sum(rows, (r) => r.openNow)}</td>
      <td className={tx('n')}>{sum(rows, (r) => r.waitingForReview)}</td>
      <td className={tx('n')}>{sum(rows, (r) => r.overdue)}</td>
      <td className={tx('n')}>{sum(rows, (r) => r.longTimers)}</td>
      <td className={tx('n')}>{sum(rows, (r) => r.selfApproved)}</td>
      <td className={tx('n')}>{DASH}</td>
      <td />
    </>
  );
}

export function TicketsPeople({ data, onCsv, csvBusy, csvError }: { data: TicketsPeopleData; onCsv?: () => void; csvBusy?: boolean; csvError?: boolean }) {
  const [mode, setMode] = useState<'att' | 'all'>('att');
  const all = data.rows;
  const att = all.filter((r) => r.reasons.length > 0);
  const rows = mode === 'att' ? att : all;
  // Rows shown + people not shown + tickets nobody owns = the cards (owner, 15 Dec).
  const hidden = mode === 'att' ? all.filter((r) => r.reasons.length === 0) : [];
  const nl = data.notListed;
  const notListed = nl && (nl.finished || nl.openNow || nl.overdue || nl.hours) ? nl : null;
  const k = data.kpis;
  return (
    <ChartCard
      className={tx('mt')}
      title="Work by person"
      info="One row per person, A to Z, for the dates picked. Open now, waiting and overdue are as of today. No rankings."
      right={
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className={tx('tg')} role="tablist" aria-label="Which people">
            <button type="button" role="tab" aria-selected={mode === 'att'} className={tx(mode === 'att' && 'on')} onClick={() => setMode('att')}>
              Needs attention <span className={tx('num')}>{att.length}</span>
            </button>
            <button type="button" role="tab" aria-selected={mode === 'all'} className={tx(mode === 'all' && 'on')} onClick={() => setMode('all')}>
              Everyone <span className={tx('num')}>{all.length}</span>
            </button>
          </div>
          <button type="button" className={tx('dl')} onClick={onCsv} disabled={csvBusy} aria-label="Download the list as CSV">
            <IconDownload />
            {csvBusy ? 'Preparing…' : 'CSV'}
          </button>
        </div>
      }
    >
      {csvError && <p className={tx('err')} role="alert">The file could not be prepared. Try again.</p>}
      <div className={tx('tw')}>
        <table className={tx('nw')}>
          <thead>
            <tr>
              <th>Person</th><th>Department</th><th className={tx('n')}>Hours tracked</th><th className={tx('n')}>Finished</th><th className={tx('n')}>Open now</th>
              <th className={tx('n')}>Waiting for review</th><th className={tx('n')}>Overdue</th><th className={tx('n')}>Timers over 10 h</th><th className={tx('n')}>Self-approved</th>
              <th className={tx('n')}>“General”</th><th>Needs a look</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && emptyRow(11, mode === 'att' ? 'No one needs a look for these filters' : 'No one in these filters')}
            {rows.map((r) => (
              <tr key={r.userId}>
                <td>
                  <div className={tx('who')}>
                    <i>{initials(r.name)}</i>
                    <span><b>{r.name}</b>{r.isTeamLead && <small>Team lead</small>}</span>
                  </div>
                </td>
                <td>{r.department ?? DASH}</td>
                <td className={tx('n')}>{dash(r.hours)}</td>
                <td className={tx('n')}><Z v={r.finished} /></td>
                <td className={tx('n')}><Z v={r.openNow} /></td>
                <td className={tx('n')}><Z v={r.waitingForReview} /></td>
                <td className={tx('n')}><Z v={r.overdue} red={r.overdue >= 3} /></td>
                <td className={tx('n')}><Z v={r.longTimers} red /></td>
                <td className={tx('n')}><Z v={r.selfApproved} /></td>
                <td className={tx('n')}>{dash(r.generalShare, (v) => `${Math.round(v)}%`)}</td>
                <td style={{ whiteSpace: 'normal', minWidth: 170 }}>
                  {r.reasons.length === 0
                    ? DASH
                    : r.reasons.map((w) => <span key={w} className={tx('why', /overdue|timer/.test(w) && 'whyR')}>{w}</span>)}
                </td>
              </tr>
            ))}
            <tr className={tx('tot')}>
              <td colSpan={2}>{rows.length} of {all.length} people</td>
              <SumCells rows={rows} />
            </tr>
            {hidden.length > 0 && (
              <tr className={tx('nl')}>
                <td colSpan={2}>+ {hidden.length} {hidden.length === 1 ? 'person' : 'people'} not shown here (see Everyone)</td>
                <SumCells rows={hidden} />
              </tr>
            )}
            {notListed && (
              <tr className={tx('nl')}>
                <td colSpan={2}>+ not listed: tickets nobody owns yet</td>
                <td className={tx('n')}>{dash(notListed.hours)}</td>
                <td className={tx('n')}>{IN(notListed.finished)}</td>
                <td className={tx('n')}>{notListed.openNow}</td>
                <td className={tx('n')}>{notListed.waitingForReview}</td>
                <td className={tx('n')}>{notListed.overdue}</td>
                <td className={tx('n')}>{DASH}</td>
                <td className={tx('n')}>{DASH}</td>
                <td className={tx('n')}>{DASH}</td>
                <td />
              </tr>
            )}
            {(hidden.length > 0 || notListed) && (
              <tr className={tx('tot')}>
                <td colSpan={2}>Total, as on the cards</td>
                <td className={tx('n')}>{dash(k.hoursTracked.hours)}</td>
                <td className={tx('n')}>{k.finished.finished == null ? DASH : IN(k.finished.finished)}</td>
                <td className={tx('n')}>{k.openNow.total}</td>
                <td className={tx('n')}>{sum(all, (r) => r.waitingForReview) + (notListed?.waitingForReview ?? 0)}</td>
                <td className={tx('n')}>{k.overdueNow.total}</td>
                <td className={tx('n')}>{sum(all, (r) => r.longTimers)}</td>
                <td className={tx('n')}>{sum(all, (r) => r.selfApproved)}</td>
                <td className={tx('n')}>{DASH}</td>
                <td />
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className={tx('scale')}>
        Needs attention = 3 or more overdue, any timer over 10 hours, half or more of their approvals self-approved (team leads shown in Reviews, not here), or no hours tracked in the dates
      </div>
    </ChartCard>
  );
}

// ── Reviews waiting ─────────────────────────────────────────────────────────
type ReviewMode = 'all' | 'old' | 'self';

export function filterReviews(rows: ReviewRow[], mode: ReviewMode): ReviewRow[] {
  if (mode === 'old') return rows.filter((r) => r.waitingDays > 2);
  if (mode === 'self') return rows.filter((r) => r.samePerson);
  return rows;
}

export function TicketsReviews({ data, timeZone }: { data: TicketsReviewsData; timeZone?: string }) {
  const [mode, setMode] = useState<ReviewMode>('all');
  const t = data.tiles;
  const rows = filterReviews(data.rows, mode);
  const MAX = 80;
  return (
    <ChartCard className={tx('mt')} title="Reviews waiting" info="Every ticket sent for review and not yet approved, oldest first. Read-only: approve or send back in Tickets." right={<span className={tx('sub')}>Oldest first · read-only</span>}>
      <div className={tx('tiles', 't4')}>
        <Tile label="Waiting" value={IN(t.waiting)} />
        <Tile label="Over 2 days" value={IN(t.overTwoDays)} al={t.overTwoDays > 0} />
        <Tile label="Oldest waiting" value={t.oldestDays == null ? DASH : plural(t.oldestDays, 'day')} al={(t.oldestDays ?? 0) > 2} />
        <Tile label="Avg days to review" value={dash(t.avgDaysToReview, (v) => v.toFixed(1))} note="by another person · last 30 days" />
      </div>
      <div className={tx('fbar')}>
        <div className={tx('tg')} role="tablist" aria-label="Which reviews">
          {([['all', 'All'], ['old', 'Over 2 days'], ['self', 'Reviewer is the doer']] as Array<[ReviewMode, string]>).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={mode === k} className={tx(mode === k && 'on')} onClick={() => setMode(k)}>{label}</button>
          ))}
        </div>
      </div>
      <div className={tx('tw')}>
        <table className={tx('nw')}>
          <thead>
            <tr><th>Ticket</th><th>Done by</th><th>Reviewer</th><th>Department</th><th>Sent for review</th><th className={tx('n')}>Waiting</th><th className={tx('n')}>Hours tracked</th><th /></tr>
          </thead>
          <tbody>
            {rows.length === 0 && emptyRow(8, 'Nothing waiting for review')}
            {rows.slice(0, MAX).map((r) => (
              <tr key={r.ticket.id}>
                <td><TicketCell t={r.ticket} /></td>
                <td>{r.doneBy ?? DASH}</td>
                <td>{r.reviewer ?? 'Not picked up yet'}{r.samePerson && <> <span className={tx('why', 'whyR')}>Same person</span></>}</td>
                <td>{r.department ?? DASH}</td>
                <td className={tx('num')}>{dayMonth(r.sentAt, timeZone)}</td>
                <td className={tx('n')}>{r.waitingDays > 2 ? <b className={tx('red')}>{r.waitingDays} days</b> : plural(r.waitingDays, 'day')}</td>
                <td className={tx('n')}>{dash(r.hoursTracked, (h) => `${h.toFixed(1)} h`)}</td>
                <td><OpenTicket t={r.ticket} /></td>
              </tr>
            ))}
            {moreRow(8, Math.min(MAX, rows.length), rows.length)}
          </tbody>
        </table>
      </div>
    </ChartCard>
  );
}
