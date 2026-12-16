'use client';

// The eight Workday KPI cards in three groups (Recorded time, Workdays, Can we
// trust the data), as in the owner's design. Every number comes from the
// server (data.kpis of whichever view is open). While loading, or when a
// number cannot be worked out, the card shows "—", never 0.
import type { ReactNode } from 'react';
import { tipText, useTip } from '@/components/hr-management/people/people-ui';
import { HRS, IN } from '../tickets/tickets-query';
import { Count, KpiGroup } from '../tickets/tickets-ui';
import type { WorkdayKpis as Kpis } from './workday-types';
import { hm } from './workday-query';
import { wx } from './workday-ui';

const NO_DATES = 'No data for these dates';

/** Tickets' KpiCard with the Workday classes too (wx), so the Workday layout rules reach it. */
function KpiCard({ label, tip, value, viz, sub }: { label: ReactNode; tip: ReactNode; value: ReactNode; viz?: ReactNode; sub: ReactNode }) {
  const tipProps = useTip();
  return (
    <div className={wx('kc', 'k2')} tabIndex={0} {...tipProps(tip)}>
      <div className={wx('kl')}>{label}</div>
      <div className={wx('kr')}>
        <div className={wx('kv', 'num')}>{value}</div>
        <div className={wx('kvz')}>{viz}</div>
      </div>
      <div className={wx('ks')}>{sub}</div>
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
          tip={tipText('Workday hours', 'Working time people recorded in their workday, in the dates picked. People = those with at least one workday in the dates. Meetings are inside it. Breaks are not. Auto-closed workdays and workdays that need review are kept apart and not added in.')}
          value={<Count value={has ? wh?.hours : null} format={HRS} />}
          sub={dated(wh && <><b>{wh.people}</b> people with a workday · <b>{wh.keptApartHours == null ? '—' : HRS(wh.keptApartHours)} h</b> kept apart</>)}
        />
        <KpiCard
          label="Meeting hours"
          tip={tipText('Meeting hours', <>Time recorded as meetings. Already part of workday hours, never added again.<br />Bar = share of workday hours.</>)}
          value={<Count value={has ? mt?.hours : null} format={HRS} />}
          viz={<div className={wx('pbar')}><i style={{ width: `${share}%` }} /></div>}
          sub={dated(mt && <><b>{mt.share.value == null ? '—' : `${Math.round(mt.share.value)}%`}</b> of workday hours</>)}
        />
        <KpiCard
          label="Break hours"
          tip={tipText('Break hours', 'Manual breaks and calls. Not part of workday hours. A meeting is never a break.')}
          value={<Count value={has ? br?.hours : null} format={HRS} />}
          sub={dated(br && <><b>{br.minutesPerWorkday ?? '—'} min</b> a workday · calls included</>)}
        />
      </KpiGroup>

      <KpiGroup title="Workdays" d={1}>
        <KpiCard
          label="Workdays recorded"
          tip={tipText('Workdays recorded', 'Days on which a person recorded a workday, in the dates picked. A day can have several sessions; they are added up into one workday.')}
          value={<Count value={wd?.count} format={IN} />}
          sub={dated(wd && <><b>{wd.sessions == null ? '—' : IN(wd.sessions)}</b> sessions added up</>)}
        />
        <KpiCard
          label="Average workday"
          tip={tipText('Average workday', 'Workday hours ÷ workdays. Auto-closed workdays and workdays that need review are left out. A plain average, not a target.')}
          value={has ? hm(av?.minutes) : '—'}
          viz={<Spark values={has ? av?.lastSix.map((m) => m.minutes) ?? [] : []} />}
          sub={dated(av && <>across <b>{av.workdays == null ? '—' : IN(av.workdays)}</b> workdays</>)}
        />
        <KpiCard
          label={<Now label="Active workdays" />}
          tip={tipText('Active workdays', <>People whose workday has started and not ended, right now.<br />Bar: working · in a meeting · on a break or call · idle.</>)}
          value={<Count value={ac?.total} format={IN} />}
          viz={<div className={wx('sbar')}>{parts.map(([v, c], i) => <i key={i} style={{ width: `${(v / partsTotal) * 100}%`, background: c }} />)}</div>}
          sub={sub(ac && <>Working <b>{ac.working}</b> · meeting <b>{ac.inMeeting}</b> · break <b>{ac.onBreakOrCall}</b> · idle <b>{ac.idle}</b></>)}
        />
      </KpiGroup>

      <KpiGroup title="Can we trust the data" d={2}>
        <KpiCard
          label="Auto-closed"
          tip={tipText('Auto-closed', <>Workdays in the dates picked that the system ended: the midnight close or the inactivity logout. Nobody confirms them today, so their hours are kept apart.<br />Ring = share of all workdays.</>)}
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
          tip={tipText('Needs review', 'Items in the Needs review list, right now: a workday still open from an earlier day, a workday longer than 16 hours, or a session that ends before it starts. Same count as the list. Their hours are kept apart from workday hours until they are fixed. A workday still open from an earlier day counts 0 hours until it is closed.')}
          value={<Count value={nr?.total} format={IN} />}
          sub={sub(nr && <><b>{nr.openFromEarlierDay}</b> open · <b>{nr.over16Hours}</b> over 16 h · <b>{nr.endBeforeStart}</b> end before start</>)}
        />
      </KpiGroup>
    </section>
  );
}
