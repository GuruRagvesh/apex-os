'use client';

// The eight Tickets KPI cards in three groups (Output, Reviews and due dates,
// Can we trust the data), as in the owner's design. Every number comes from
// the server (data.kpis of whichever view is open). While loading, or when a
// number cannot be worked out, the card shows "—", never 0.
import type { ReactNode } from 'react';
import { tipText } from '@/components/hr-management/people/people-ui';
import type { OpenStatus, TicketsKpis } from './tickets-types';
import { HRS, IN, dash } from './tickets-query';
import { Count, KpiCard, KpiGroup, tx } from './tickets-ui';

export const OPEN_PARTS: Array<[OpenStatus, string, string]> = [
  ['OPEN', 'Open', 'var(--s5)'],
  ['IN_PROGRESS', 'In progress', 'var(--s2)'],
  ['REVIEW', 'Under review', 'var(--s4)'],
];
const pct0 = (v: number) => `${Math.round(v)}%`;
const NONE_IN_DATES = 'No tickets in these dates';

function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return <svg className={tx('spk', 'spkN')} viewBox="0 0 64 26" aria-hidden="true" />;
  const mx = Math.max(...values);
  const mn = Math.min(...values);
  const last = values.length - 1;
  const X = (k: number) => 3 + (k * 58) / last;
  const Y = (v: number) => 22 - ((v - mn) / (mx - mn || 1)) * 18;
  return (
    <svg className={tx('spk', 'spkN')} viewBox="0 0 64 26" aria-hidden="true">
      <polyline points={values.map((v, k) => `${X(k).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')} />
      <circle cx={X(last)} cy={Y(values[last])} r="2.6" />
    </svg>
  );
}

export function TicketsKpis({ kpis }: { kpis: TicketsKpis | undefined }) {
  const k = kpis;
  const sub = (node: ReactNode) => (k ? node : '');

  const h6 = k?.hoursTracked.lastSix.map((m) => m.hours) ?? [];
  const m6 = Math.max(1, ...h6);
  // Tickets finished: two counts, never a percentage of each other.
  const fin = k?.finished.finished ?? null;
  const sta = k?.finished.started ?? 0;
  const fm = Math.max(sta, fin ?? 0, 1);
  const open = k?.openNow;
  const wr = k?.waitingForReview;
  const od = k?.overdueNow;
  const odOn = od ? Math.min(10, Math.ceil(od.total / 10)) : 0;
  const sa = k?.selfApproved;
  const gn = k?.general;
  const lt = k?.longTimers;

  return (
    <section className={`${tx('kpis', 'kg')} ${tx('tkg')}`} aria-label="Key numbers">
      <KpiGroup title="Output" d={0}>
        <KpiCard
          label="Hours tracked"
          tip={tipText('Hours tracked', <>Time logged with the ticket timer in the dates picked. Only timer minutes count; typed-in guesses do not.<br />Bars = last 6 months.</>)}
          value={<Count value={k?.hoursTracked.hours} format={HRS} />}
          viz={<div className={tx('mb5')}>{h6.map((v, i) => <i key={i} style={{ height: `${Math.max(2, (v / m6) * 24)}px` }} />)}</div>}
          sub={sub(k?.hoursTracked.hours == null ? NONE_IN_DATES : <><b>{dash(k.hoursTracked.perPersonMonth, HRS)} h</b> per person a month · over all <b>{k.hoursTracked.people}</b> people in view</>)}
        />
        <KpiCard
          label="Tickets finished"
          tip={tipText('Tickets finished', <>Tickets that reached Done in the dates picked. Cancelled tickets are not finished.<br />Started is a separate count: a ticket finished in these dates may have started earlier, so the two are not a percentage of each other.<br />Bars: started and finished.</>)}
          value={<Count value={fin} format={IN} />}
          viz={
            <svg className={tx('tfBars')} viewBox="0 0 44 40" width="44" height="40" role="img" aria-label="Started and finished">
              <rect x="0" y="7" height="10" rx="3" width={fin == null ? 0 : ((44 * sta) / fm).toFixed(1)} fill="var(--s5)" />
              <rect x="0" y="23" height="10" rx="3" width={fin == null ? 0 : ((44 * fin) / fm).toFixed(1)} fill="var(--s1)" />
            </svg>
          }
          sub={sub(fin == null ? NONE_IN_DATES : <><b>{IN(sta)}</b> started in the same dates</>)}
        />
        <KpiCard
          label="Open now"
          tip={tipText('Open now', <>Tickets not Done and not cancelled, right now, whatever dates are picked.<br />Bar: Open · In progress · Under review.</>)}
          value={<Count value={open?.total} format={IN} />}
          viz={<div className={tx('sbar')}>{OPEN_PARTS.map(([st, , c]) => <i key={st} style={{ width: `${open?.total ? (open.byStatus[st] / open.total) * 100 : 0}%`, background: c }} />)}</div>}
          sub={sub(open && <>{OPEN_PARTS.map(([st, label], i) => <span key={st}>{i > 0 && ' · '}{label} <b>{open.byStatus[st]}</b></span>)}</>)}
        />
      </KpiGroup>

      <KpiGroup title="Reviews and due dates" d={1}>
        <KpiCard
          label="Waiting for review"
          bad={!!wr && wr.overTwoDays > 0}
          tip={tipText('Waiting for review', <>Tickets of the people in these filters that are in review right now (the Kanban Review column), whoever reviews them. The same number as Under review, the Reviews waiting list and the Work by person column.<br />Red when any has waited more than 2 days.</>)}
          value={<Count value={wr?.total} format={IN} />}
          viz={<svg className={tx('clk')} viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path className={tx('hand')} d="M12 12V7" /><path d="M12 12h3.5" /></svg>}
          sub={sub(wr && (wr.total ? <>oldest <b>{dash(wr.oldestDays)} days</b> · <b>{wr.overTwoDays}</b> over 2 days</> : 'Nothing waiting'))}
        />
        <KpiCard
          label="Overdue now"
          tip={tipText('Overdue now', <>Open tickets whose due date has passed, right now.<br />Most tickets are due the same day they are raised, so read this with care.</>)}
          value={<Count value={od?.total} format={IN} />}
          viz={<div className={tx('dots')}>{Array.from({ length: 10 }, (_, i) => <i key={i} style={{ ['--i' as string]: i }} className={tx(i < odOn && 'on')} />)}</div>}
          sub={sub(od && (od.total ? <><b>{od.people}</b> {od.people === 1 ? 'person' : 'people'}</> : 'Nothing overdue'))}
        />
        <KpiCard
          label="Self-approved"
          tip={tipText('Self-approved', <>Approvals in the dates picked where the person who did the work also approved it.<br />Ring = share of all approvals.</>)}
          value={<Count value={sa?.value} format={pct0} />}
          viz={
            <svg className={tx('ring')} viewBox="0 0 40 40" aria-hidden="true">
              <circle cx="20" cy="20" r="16" className={tx('rb')} />
              <circle cx="20" cy="20" r="16" className={tx('rf')} pathLength={100} strokeDasharray={`${(sa?.value ?? 0).toFixed(1)} 100`} style={{ stroke: 'var(--s4)' }} />
            </svg>
          }
          sub={sub(sa && (sa.value == null ? 'No approvals in these dates' : <><b>{IN(sa.numerator)}</b> of <b>{IN(sa.denominator)}</b> approvals</>))}
        />
      </KpiGroup>

      <KpiGroup title="Can we trust the data" d={2}>
        <KpiCard
          label="Timers over 10 hours"
          tip={tipText('Timers over 10 hours', <>Timer sessions in the dates picked that ran more than 10 hours. Usually a timer left running.<br />Line = last 6 months.</>)}
          value={<Count value={lt?.count} format={IN} />}
          viz={<Spark values={lt?.lastSix.map((m) => m.count) ?? []} />}
          sub={sub(lt && (lt.count ? <><b>{lt.people}</b> {lt.people === 1 ? 'person' : 'people'} · <b>{HRS(lt.hours)} h</b> on them</> : 'None in these dates'))}
        />
        <KpiCard
          label="Marked “General”"
          tip={tipText('Marked “General”', 'Tickets raised in the dates picked with work type “General” instead of a real type. Lower is better.')}
          value={<Count value={gn?.value} format={pct0} />}
          viz={<div className={tx('pbar')}><i style={{ width: `${gn?.value ?? 0}%` }} /></div>}
          sub={sub(gn && (gn.value == null ? NONE_IN_DATES : <><b>{IN(gn.numerator)}</b> of <b>{IN(gn.denominator)}</b> tickets raised</>))}
        />
      </KpiGroup>
    </section>
  );
}
