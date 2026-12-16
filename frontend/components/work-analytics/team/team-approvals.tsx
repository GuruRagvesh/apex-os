'use client';

// Team -> Approvals: what is waiting for the viewer's decision, oldest first
// (docs/design/team/team.html, Approvals view). Read-only: no approve or reject
// control anywhere; each row opens the screen where it is decided. Counts and
// rows come from the server, which reads them from each screen's own list; the
// browser only filters the rows it already has (tiles) and draws them.
import { useState } from 'react';
import Link from 'next/link';
import { ChartCard } from '@/components/hr-management/people/people-charts';
import { useTip } from '@/components/hr-management/people/people-ui';
import type { HrAccess } from '@/components/hr-management/hr-api';
import { Who } from '../workday/workday-ui';
import { approvalLink } from './team-approvals-links';
import { APPROVAL_KINDS, type ApprovalKind, type ApprovalShared, type TeamApprovalRow, type TeamApprovalsData } from './team-approvals-types';
import { dayName, leaveWords, nameMatches, tm } from './team-ui';

/** Tile and chip names, as in the design. */
export const KIND: Record<ApprovalKind, { tile: string; chip: string; shade: '' | 'd' | 'g' }> = {
  review: { tile: 'Reviews in your queue', chip: 'Ticket review', shade: '' },
  signoff: { tile: 'Ticket sign-offs', chip: 'Ticket sign-off', shade: '' },
  leave: { tile: 'Leave requests', chip: 'Leave request', shade: 'g' },
  correction: { tile: 'Attendance corrections', chip: 'Attendance correction', shade: 'g' },
  asset: { tile: 'Asset requests', chip: 'Asset request', shade: 'd' },
};

/** Owner-approved (#373): with HR Management on, the corrections link lands on HR Management's Requests, which lists every
 * pending item in HR scope, not only what this viewer can decide. The tile says so instead of the count implying a match. */
export const CORRECTIONS_HR_TIP = 'Counts what you can decide. The Requests screen may list more.';

/** Who else can decide it: never implied to be the viewer's alone. */
export const SHARED: Record<Exclude<ApprovalShared, null>, string> = {
  hr: 'Any HR or admin can decide',
  reviewers: 'Other reviewers can decide it too',
};

/** Why a kind is left out, for the footnote. */
const OFF_NOTE: Record<ApprovalKind, string> = {
  review: 'ticket reviews',
  signoff: 'ticket sign-offs',
  leave: 'leave requests',
  correction: 'attendance corrections (their decision route is switched off)',
  asset: 'asset requests',
};

const words = (s: string) => {
  const w = s.replace(/_/g, ' ').toLowerCase().trim();
  return w ? w : 'correction';
};

function what(r: TeamApprovalRow): string {
  const num = [r.number, r.title].filter(Boolean).join(' · ');
  switch (r.kind) {
    case 'review':
    case 'asset':
      return num || '—';
    case 'signoff':
      return `${num || '—'} · newly raised, needs your OK`;
    case 'leave': {
      const l = r.leave;
      if (!l) return '—';
      const span = l.from === l.to ? dayName(l.from) : leaveWords({ from: l.from, to: l.to }, '0000-00-00');
      const days = l.halfDay ? 'half day' : l.days === null ? null : `${l.days} ${l.days === 1 ? 'day' : 'days'}`;
      return [span, days].filter(Boolean).join(' · ');
    }
    case 'correction':
      return r.correction ? `${dayName(r.correction.date)} · ${words(r.correction.type)}` : '—';
  }
}

/** "Today", "1 day", "2 days"; over 2 days in red (the design's threshold); "—" when nothing usable is stored. */
export function Waiting({ days }: { days: number | null }) {
  if (days === null) return <>—</>;
  if (days > 2) return <b style={{ color: 'var(--alert)' }}>{days} days</b>;
  if (days === 0) return <>Today</>;
  return <>{days} {days === 1 ? 'day' : 'days'}</>;
}

export function TeamApprovals({ data, hrAccess, q = '' }: { data: TeamApprovalsData; hrAccess: HrAccess | null | undefined; q?: string }) {
  const [kind, setKind] = useState<ApprovalKind | 'all'>('all');
  const tipProps = useTip();
  const tileTip = (k: ApprovalKind | 'all') => (k === 'correction' && hrAccess?.retireOldPages ? tipProps(CORRECTIONS_HR_TIP) : {});
  const kinds = APPROVAL_KINDS.filter((k) => !data.off.includes(k));
  const total = kinds.reduce((s, k) => s + (data.counts[k] ?? 0), 0);
  // The tiles keep the server's counts (they equal the cards); the search box narrows the rows shown, together with the tile picked.
  const shown = data.rows.filter((r) => (kind === 'all' || r.kind === kind) && nameMatches(r.person, q));
  const listed = (k: ApprovalKind | 'all') => (k === 'all' ? data.rows.length : data.rows.filter((r) => r.kind === k).length);
  const count = (k: ApprovalKind | 'all') => (k === 'all' ? total : data.counts[k] ?? 0);
  const more = count(kind) - listed(kind);
  return (
    <ChartCard className={tm('mt')} title="Waiting for a decision" info="Requests you can decide, oldest first. This page only lists them: each row opens the screen where the decision is made." right={<span className={tm('sub')}>Oldest first · decide in the linked screen</span>}>
      <div className={tm('tiles', 't6')}>
        {(['all', ...kinds] as Array<ApprovalKind | 'all'>).map((k) => (
          <button key={k} type="button" className={tm('tile', kind === k && 'on')} aria-pressed={kind === k} onClick={() => setKind(kind === k && k !== 'all' ? 'all' : k)} {...tileTip(k)}>
            <small>{k === 'all' ? 'All' : KIND[k].tile}</small>
            <b className={tm('num')}>{count(k)}</b>
          </button>
        ))}
      </div>
      <div className={tm('tw')}>
        <table className={tm('tt', 'apt')} style={{ minWidth: 860 }}>
          <thead>
            <tr><th>Kind</th><th>From</th><th>Department</th><th>What</th><th className={tm('n')}>Waiting</th><th>Where it is decided</th></tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--muted)', padding: 18 }}>{data.rows.length && q.trim() ? 'No one matches' : 'Nothing is waiting for you'}</td></tr>
            )}
            {shown.map((r) => {
              const link = approvalLink(r, hrAccess);
              return (
                <tr key={`${r.kind}-${r.id}`}>
                  <td><span className={tm('kd', KIND[r.kind].shade)}>{KIND[r.kind].chip}</span></td>
                  <td>{r.person ? <Who name={r.person} /> : '—'}</td>
                  <td>{r.department ?? '—'}</td>
                  <td className={tm('wrap')} style={{ minWidth: 200 }}>
                    {what(r)}
                    {r.shared && <span className={tm('apsh')}>{SHARED[r.shared]}</span>}
                  </td>
                  <td className={tm('n')}><Waiting days={r.waitingDays} /></td>
                  <td>{link ? <Link className={tm('olk')} href={link.href}>{link.label} ›</Link> : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {more > 0 && <div className={tm('rsub')} style={{ marginTop: 8 }}>The oldest {listed(kind)} are listed; open the linked screen for all {count(kind)}.</div>}
      <div className={tm('scale')}>
        Each row opens the screen where it is decided. Profile changes and company-wide review items are not listed here.
        {data.off.length > 0 && ` Not listed: ${data.off.map((k) => OFF_NOTE[k]).join(', ')}.`}
      </div>
    </ChartCard>
  );
}
