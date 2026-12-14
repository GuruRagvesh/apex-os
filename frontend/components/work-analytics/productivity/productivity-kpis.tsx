'use client';

// The eight Productivity KPI cards in three groups (Work record coverage, Gaps
// and outcomes, Can we trust the data), as in the owner's design. Every number
// comes from the server (data.kpis of whichever view is open); minutes are
// rounded here only for display. While loading, or when a number cannot be
// worked out, the card shows "—", never 0.
import type { ReactNode } from 'react';
import { tipText, useTip } from '@/components/hr-management/people/people-ui';
import { IN } from '../tickets/tickets-query';
import { Count, KpiGroup } from '../tickets/tickets-ui';
import { wx } from '../workday/workday-ui';
import type { ProductivityKpis as Kpis } from './productivity-types';
import { px } from './productivity-ui';
import { pct } from './productivity-query';

const NO_DATES = 'No data for these dates';
const H = (minutes: number | null | undefined) => (minutes == null ? null : Math.round(minutes / 60));

/** Copy of Workday's local KpiCard (workday-kpis.tsx), which is not exported: Tickets' card with the Workday classes (wx); the sub-line also takes px('ks'). */
function KpiCard({ label, tip, value, viz, sub }: { label: ReactNode; tip: ReactNode; value: ReactNode; viz?: ReactNode; sub: ReactNode }) {
  const tipProps = useTip();
  return (
    <div className={wx('kc', 'k2')} tabIndex={0} {...tipProps(tip)}>
      <div className={wx('kl')}>{label}</div>
      <div className={wx('kr')}>
        <div className={wx('kv', 'num')}>{value}</div>
        <div className={wx('kvz')}>{viz}</div>
      </div>
      <div className={px('ks')}>{sub}</div>
    </div>
  );
}

function Ring({ value }: { value: number }) {
  return (
    <svg className={wx('ring')} viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="16" className={wx('rb')} />
      <circle cx="20" cy="20" r="16" className={wx('rf')} pathLength={100} strokeDasharray={`${Math.max(0, Math.min(100, value)).toFixed(1)} 100`} style={{ stroke: 'var(--s2)' }} />
    </svg>
  );
}

/** The design's overlap line: the six months ending at the last month picked, scaled to the largest. */
function Spark({ values }: { values: number[] }) {
  if (values.length === 0) return <svg className={wx('spk', 'spkN')} viewBox="0 0 64 26" aria-hidden="true" />;
  const mx = Math.max(1, ...values);
  const pts = values.map((y, i) => `${4 + (i * 56) / Math.max(1, values.length - 1)},${22 - (18 * y) / mx}`).join(' ');
  return (
    <svg className={wx('spk', 'spkN')} viewBox="0 0 64 26" aria-hidden="true">
      <polyline points={pts} />
    </svg>
  );
}

export function ProductivityKpis({ kpis }: { kpis: Kpis | undefined }) {
  const k = kpis;
  const has = k?.comparableHours.minutes != null;
  const sub = (node: ReactNode) => (k ? (has ? node : NO_DATES) : '');
  const ch = k?.comparableHours;
  const mh = k?.matchedHours;
  const cv = k?.coverage;
  const uh = k?.unmatchedHours;
  const nd = k?.daysNoTicketWork;
  const ia = k?.approvedByAnother;
  const ov = k?.timerOverlap;
  const lo = k?.daysLeftOut;

  return (
    <section className={`${wx('kpis', 'kg')} ${wx('tkg', 'wdk')} ${px('pdk')}`} aria-label="Key numbers">
      <KpiGroup title="Work record coverage" d={0}>
        <KpiCard
          label="Comparable work hours"
          tip={tipText('Comparable work hours', 'Workday hours on days that can be compared with ticket timers: meetings taken out (breaks are never inside workday hours), and auto-closed workdays left out.')}
          value={<Count value={has ? H(ch?.minutes) : null} format={IN} />}
          sub={sub(ch && <><b>{ch.days == null ? '—' : IN(ch.days)}</b> comparable days · <b>{ch.people}</b> people</>)}
        />
        <KpiCard
          label="Matched ticket hours"
          tip={tipText('Matched ticket hours', 'The part of comparable work hours when a ticket timer was running. Overlapping timers are counted once. A timer entry longer than 10 hours counts only in the workday it started in, and adds nothing to later workdays.')}
          value={<Count value={has ? H(mh?.minutes) : null} format={IN} />}
          sub={sub(<>ticket timers inside the workday</>)}
        />
        <KpiCard
          label="Work coverage"
          tip={tipText('Work coverage', <>Matched ticket hours ÷ comparable work hours. Added up in minutes first, never an average of people. Timers still running are counted up to now.<br />Ring = coverage.</>)}
          value={has ? pct(cv?.rate.value) : '—'}
          viz={<Ring value={has ? cv?.rate.value ?? 0 : 0} />}
          sub={sub(cv && <><b>{IN(Math.round(cv.rate.numerator / 60))}</b> of <b>{IN(Math.round(cv.rate.denominator / 60))}</b> hours</>)}
        />
      </KpiGroup>

      <KpiGroup title="Gaps and outcomes" d={1}>
        <KpiCard
          label="Unmatched work hours"
          tip={tipText('Unmatched work hours', 'Comparable work hours with no ticket timer running. It means the work has no ticket record. It does not mean the time was wasted.')}
          value={<Count value={has ? H(uh?.minutes) : null} format={IN} />}
          sub={sub(uh && <><b>{pct(uh.share.value)}</b> of comparable work · no ticket record</>)}
        />
        <KpiCard
          label="Days with no ticket work"
          tip={tipText('Days with no ticket work', 'Comparable days when a person recorded a workday and no ticket timer at all.')}
          value={<Count value={has ? nd?.count : null} format={IN} />}
          sub={sub(nd && <><b>{pct(nd.share.value)}</b> of <b>{IN(nd.share.denominator)}</b> comparable days</>)}
        />
        <KpiCard
          label="Approved by another person"
          tip={tipText('Approved by another person', <>Approvals in the dates picked given by someone other than the person who did the work. The count comes from Tickets.<br />Ring = share of all approvals.</>)}
          value={has ? pct(ia?.rate.value) : '—'}
          viz={<Ring value={has ? ia?.rate.value ?? 0 : 0} />}
          sub={sub(ia && <><b>{IN(ia.rate.numerator)}</b> of <b>{IN(ia.rate.denominator)}</b> approvals</>)}
        />
      </KpiGroup>

      <KpiGroup title="Can we trust the data" d={2}>
        <KpiCard
          label="Timer overlap"
          tip={tipText('Timer overlap', 'Extra hours created when one person had two ticket timers running at the same time. A timer entry longer than 10 hours is left out of timer overlap; it counts for matched hours only in the workday it started in.')}
          value={<Count value={has ? H(ov?.minutes) : null} format={IN} />}
          viz={<Spark values={has ? ov?.lastSix.map((m) => m.minutes) ?? [] : []} />}
          sub={sub(ov && <><b>{ov.peopleOverFiveHours}</b> people over 5 hours</>)}
        />
        <KpiCard
          label="Days left out"
          tip={tipText('Days left out', 'Days that cannot be compared and are left out of coverage: an auto-closed workday, or a workday the app marks for review (still open from an earlier day, or over 16 hours).')}
          value={<Count value={has ? lo?.count : null} format={IN} />}
          sub={sub(lo && <><b>{pct(lo.share.value)}</b> of <b>{IN(lo.share.denominator)}</b> workdays</>)}
        />
      </KpiGroup>
    </section>
  );
}
