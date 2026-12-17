'use client';

// The eight Workday KPI cards in three groups (Recorded time, Workdays, Can we
// trust the data), as in the owner's design. Every number comes from the
// server (data.kpis of whichever view is open). While loading, or when a
// number cannot be worked out, the card shows "—", never 0.
import type { ReactNode } from 'react';
import { useTip } from '@/components/hr-management/people/people-ui';
import { HRS, IN } from '../tickets/tickets-query';
import { Count, KpiGroup, kpiTipBody, tipOf, type KpiTip } from '../tickets/tickets-ui';
import type { WorkdayKpis as Kpis } from './workday-types';
import { hm } from './workday-query';
import { wx } from './workday-ui';

const NO_DATES = 'No data for these dates';

/** Tickets' KpiCard with the Workday classes too (wx), so the Workday layout rules reach it. Name and number only; the figures line is in the hover box. */
function KpiCard({ label, tip, value, viz, sub }: { label: ReactNode; tip: KpiTip; value: ReactNode; viz?: ReactNode; sub: ReactNode }) {
  const tipProps = useTip();
  return (
    <div className={wx('kc', 'k2')} tabIndex={0} {...tipProps(kpiTipBody(tip, sub))}>
      <div className={wx('kl')}>{label}</div>
      <div className={wx('kr')}>
        <div className={wx('kv', 'num')}>{value}</div>
        <div className={wx('kvz')}>{viz}</div>
      </div>
    </div>
  );
}

function Now({ label }: { label: string }) {
  return <>{label}<span className={wx('nowb')}>Now</span></>;
}

/** The design's average-workday line: last six months, no end dot. */
function Spark({ values }: { values: Array<number | null> }) {
  const v = values.filter((x): x is number => x != null);
  if (v.length === 0) return <svg className={wx('spk', 'spkN')} viewBox="0 0 64 26" aria-hidden="true" />;
  const mn = Math.min(...v) - 10;
  const mx = Math.max(...v) + 10;
  const pts = v.map((y, i) => `${4 + (i * 56) / Math.max(1, v.length - 1)},${22 - (18 * (y - mn)) / (mx - mn)}`).join(' ');
  return (
    <svg className={wx('spk', 'spkN')} viewBox="0 0 64 26" aria-hidden="true">
      <polyline points={pts} />
    </svg>
  );
}

export function WorkdayKpis({ kpis }: { kpis: Kpis | undefined }) {
  const k = kpis;
  const sub = (node: ReactNode) => (k ? node : '');
  const has = k?.workdaysRecorded.count != null;
  const dated = (node: ReactNode) => sub(has ? node : NO_DATES);
  const wh = k?.workdayHours;
  const mt = k?.meetingHours;
  const br = k?.breakHours;
  const wd = k?.workdaysRecorded;
  const av = k?.averageWorkday;
  const ac = k?.activeNow;
  const au = k?.autoClosed;
  const nr = k?.needsReviewNow;
  const share = has ? mt?.share.value ?? 0 : 0;
  const ring = has ? au?.share.value ?? 0 : 0;
  const parts: Array<[number, string]> = ac ? [[ac.working, 'var(--s2)'], [ac.inMeeting, 'var(--s1)'], [ac.onBreakOrCall, 'var(--s5)'], [ac.idle, 'var(--s6)']] : [];
  const partsTotal = parts.reduce((s, [v]) => s + v, 0) || 1;

  return (
    <section className={`${wx('kpis', 'kg')} ${wx('tkg', 'wdk')}`} aria-label="Key numbers">
      <KpiGroup title="Recorded time" d={0}>
        <KpiCard
          label="Workday hours"
          tip={tipOf('Workday hours', 'Time people worked. Includes meetings, not breaks.')}
          value={<Count value={has ? wh?.hours : null} format={HRS} />}
          sub={dated(wh && <><b>{wh.people}</b> people with a workday · <b>{wh.keptApartHours == null ? '—' : HRS(wh.keptApartHours)} h</b> kept apart</>)}
        />
        <KpiCard
          label="Meeting hours"
          tip={tipOf('Meeting hours', 'Time spent in meetings.')}
          value={<Count value={has ? mt?.hours : null} format={HRS} />}
          viz={<div className={wx('pbar')}><i style={{ width: `${share}%` }} /></div>}
          sub={dated(mt && <><b>{mt.share.value == null ? '—' : `${Math.round(mt.share.value)}%`}</b> of workday hours</>)}
        />
        <KpiCard
          label="Break hours"
          tip={tipOf('Break hours', 'Breaks and calls. Not work time.')}
          value={<Count value={has ? br?.hours : null} format={HRS} />}
          sub={dated(br && <><b>{br.minutesPerWorkday ?? '—'} min</b> a workday · calls included</>)}
        />
      </KpiGroup>

      <KpiGroup title="Workdays" d={1}>
        <KpiCard
          label="Workdays recorded"
          tip={tipOf('Workdays recorded', 'Days with a recorded workday.')}
          value={<Count value={wd?.count} format={IN} />}
          sub={dated(wd && <><b>{wd.sessions == null ? '—' : IN(wd.sessions)}</b> sessions added up</>)}
        />
        <KpiCard
          label="Average workday"
          tip={tipOf('Average workday', 'How long a normal workday is.')}
          value={has ? hm(av?.minutes) : '—'}
          viz={<Spark values={has ? av?.lastSix.map((m) => m.minutes) ?? [] : []} />}
          sub={dated(av && <>across <b>{av.workdays == null ? '—' : IN(av.workdays)}</b> workdays</>)}
        />
        <KpiCard
          label={<Now label="Active workdays" />}
          tip={tipOf('Active workdays', 'Started and not ended, right now.')}
          value={<Count value={ac?.total} format={IN} />}
          viz={<div className={wx('sbar')}>{parts.map(([v, c], i) => <i key={i} style={{ width: `${(v / partsTotal) * 100}%`, background: c }} />)}</div>}
          sub={sub(ac && <>Working <b>{ac.working}</b> · meeting <b>{ac.inMeeting}</b> · break <b>{ac.onBreakOrCall}</b> · idle <b>{ac.idle}</b></>)}
        />
      </KpiGroup>

      <KpiGroup title="Can we trust the data" d={2}>
        <KpiCard
          label="Auto-closed"
          tip={tipOf('Auto-closed', 'Workdays the person forgot to end. Not counted in hours.')}
          value={<Count value={has ? au?.workdays : null} format={IN} />}
          viz={
            <svg className={wx('ring')} viewBox="0 0 40 40" aria-hidden="true">
              <circle cx="20" cy="20" r="16" className={wx('rb')} />
              <circle cx="20" cy="20" r="16" className={wx('rf')} pathLength={100} strokeDasharray={`${Math.max(0, Math.min(100, ring)).toFixed(1)} 100`} style={{ stroke: 'var(--s4)' }} />
            </svg>
          }
          sub={dated(au && <><b>{au.share.value == null ? '—' : `${au.share.value.toFixed(1)}%`}</b> of workdays · <b>{au.hours == null ? '—' : HRS(au.hours)} h</b> shown apart</>)}
        />
        <KpiCard
          label={<Now label="Needs review" />}
          tip={tipOf('Needs review', 'Workdays with wrong times that need fixing. Not counted in hours.')}
          value={<Count value={nr?.total} format={IN} />}
          sub={sub(nr && <><b>{nr.openFromEarlierDay}</b> open · <b>{nr.over16Hours}</b> over 16 h · <b>{nr.endBeforeStart}</b> end before start</>)}
        />
      </KpiGroup>
    </section>
  );
}
