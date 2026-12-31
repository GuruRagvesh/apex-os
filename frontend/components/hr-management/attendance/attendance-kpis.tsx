'use client';

// The eight Attendance KPI cards in three groups (Presence, Away, Process), as
// in the owner's design. Every number comes from the server; with no stored
// daily records the cards say "No processed days yet", never 0.
import type { ReactNode } from 'react';
import type { AttendanceTabData } from './attendance-types';
import { DASH, IN, NO_MATCH, NOT_PROCESSED, attP, cx, hm, leaveDays } from './attendance-ui';
import { tipText, useCountUp, useTip } from '../people/people-ui';

const PC = (v: number) => `${v.toFixed(1)}%`;

/** A card's hover box: its title, then the figures (once the small line under the number), then what it means. */
const tipOf = (title: string, text: ReactNode) => ({ title, text });

function Card({ label, tip, bad, value, viz, sub }: { label: string; tip: { title: string; text: ReactNode }; bad?: boolean; value: ReactNode; viz?: ReactNode; sub: ReactNode }) {
  const tipProps = useTip();
  return (
    <div className={cx('kc', 'k2', bad && 'bad')} tabIndex={0} {...tipProps(tipText(tip.title, <><span data-kpi-sub="">{sub}</span><br />{tip.text}</>))}>
      <div className={cx('kl')}>{label}</div>
      <div className={cx('kr')}>
        <div className={cx('kv', 'num')}>{value}</div>
        <div className={cx('kvz')}>{viz}</div>
      </div>
    </div>
  );
}

function Count({ value, format }: { value: number | null; format: (v: number) => string }) {
  const v = useCountUp(value);
  return <>{v == null ? DASH : format(v)}</>;
}

function Group({ title, d, children }: { title: string; d: number; children: ReactNode }) {
  return (
    <div className={cx('kgp')} style={{ ['--d' as string]: d }}>
      <div className={cx('kgh')}><i />{title}</div>
      <div className={cx('kgi')}>{children}</div>
    </div>
  );
}

export function AttendanceKpis({ data }: { data: AttendanceTabData }) {
  const k = data.kpis;
  const a = k.total;
  const target = data.assumptions.targetPct.value;
  const ok = data.processed && data.matched;
  const none = data.processed ? NO_MATCH : NOT_PROCESSED;
  const n = a.people;
  const inD = a.inDays + a.halfDays;

  const att = ok ? attP(a) : null;
  const ot = ok && inD ? (1 - a.late / inD) * 100 : null;
  const on = ot == null ? 0 : Math.round(ot / 10);
  const sh = ok && a.closedDays ? (a.shortDays / a.closedDays) * 100 : null;
  const avg = a.closedDays ? a.workedMinutes / a.closedDays : 0;
  const lv = ok && n ? leaveDays(a) / n : null;
  const lt = leaveDays(a) || 1;
  const ns = ok && a.expected ? (a.noShow / a.expected) * 100 : null;
  const ur = a.missingIn + a.missingOut;
  const urp = ok && a.cameIn ? (ur / a.cameIn) * 100 : null;
  const um = Math.max(a.missingIn, a.missingOut, 1);
  const dw = k.decisions;
  const old = dw.oldestDays ?? 0;
  const rd = k.ready.share;

  const spark = k.noShowSpark;
  let sparkEl: ReactNode = null;
  if (ok && spark.length > 1) {
    const mx = Math.max(...spark);
    const mn = Math.min(...spark);
    const X = (i: number) => 3 + (i * 58) / (spark.length - 1);
    const Y = (v: number) => 22 - ((v - mn) / (mx - mn || 1)) * 18;
    sparkEl = (
      <>
        <polyline points={spark.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')} />
        <circle cx={X(spark.length - 1)} cy={Y(spark[spark.length - 1])} r="2.6" />
      </>
    );
  }

  return (
    <section className={cx('kpis', 'kg')} aria-label="Key numbers">
      <Group title="Presence" d={0}>
        <Card
          label="Attendance"
          bad={att != null && att < target}
          tip={tipOf('Attendance', <>Share of workdays people came in.<br />Target {target}%.</>)}
          value={<Count value={att} format={PC} />}
          viz={
            <svg className={cx('ring')} viewBox="0 0 40 40" aria-hidden="true">
              <circle cx="20" cy="20" r="16" className={cx('rb')} />
              <circle cx="20" cy="20" r="16" className={cx('rf')} pathLength={100} strokeDasharray={`${att == null ? 0 : att.toFixed(1)} 100`} />
              <line x1="12" y1="20" x2="25" y2="20" className={cx('rt')} transform={`rotate(${target * 3.6} 20 20) translate(10 0)`} />
            </svg>
          }
          sub={ok ? <><b>{IN(a.inDays + a.halfDays / 2)}</b> of <b>{IN(a.eligible)}</b> days counted</> : none}
        />
        <Card
          label="On time"
          tip={tipOf('On time', 'Days people came in on time.')}
          value={<Count value={ot} format={PC} />}
          viz={<div className={cx('dots')}>{ok && Array.from({ length: 10 }, (_, i) => <i key={i} style={{ ['--i' as string]: i }} className={cx(i < on ? 'on' : 'lt')} />)}</div>}
          sub={ok ? <><b>{IN(a.late)}</b> late days · <b>{k.peopleLate5}</b> people late {data.assumptions.lateDaysFlag}+ in a month</> : none}
        />
        <Card
          label="Short hours"
          tip={tipOf('Short hours', 'Days people worked less than 9 hours.')}
          value={<Count value={sh} format={PC} />}
          viz={<div className={cx('hbar')}><i style={{ width: ok ? `${Math.min(100, (avg / 540) * 100)}%` : 0 }} /><b /></div>}
          sub={ok ? <><b>{IN(a.shortDays)}</b> days under 9h · avg <b>{hm(avg)}</b> a day</> : none}
        />
      </Group>
      <Group title="Away" d={1}>
        <Card
          label="Leave days per person"
          tip={tipOf('Leave per person', 'Approved leave days per person.')}
          value={<Count value={lv} format={(v) => v.toFixed(1)} />}
          viz={
            <div className={cx('seg2')}>
              <i className={cx('pl')} style={{ width: ok ? `${((a.paidLeave + a.unsettledLeave) / lt) * 100}%` : 0 }} />
              <i className={cx('ul')} style={{ width: ok ? `${(a.unpaidLeave / lt) * 100}%` : 0 }} />
            </div>
          }
          sub={ok && n ? <>Paid <b>{((a.paidLeave + a.unsettledLeave) / n).toFixed(1)}</b> · Unpaid <b>{(a.unpaidLeave / n).toFixed(1)}</b></> : none}
        />
        <Card
          label="No-shows"
          tip={tipOf('No-shows', 'Absent with no approved leave.')}
          value={<Count value={ns} format={PC} />}
          viz={<svg className={cx('spk')} viewBox="0 0 64 26" aria-hidden="true">{sparkEl}</svg>}
          sub={ok ? <><b>{IN(a.noShow)}</b> days · <b>{k.peopleWithNoShow}</b> people</> : none}
        />
      </Group>
      <Group title="Process" d={2}>
        <Card
          label="Unresolved attendance"
          tip={tipOf('Unresolved attendance', 'Share of days people came in where a punch in or out is missing.')}
          value={<Count value={urp} format={PC} />}
          viz={
            <div className={cx('mb2')}>
              <i style={{ height: ok ? Math.max(2, (a.missingIn / um) * 24) : 2 }} />
              <i style={{ height: ok ? Math.max(2, (a.missingOut / um) * 24) : 2 }} />
            </div>
          }
          sub={ok ? <><b>{IN(ur)}</b> of <b>{IN(a.cameIn)}</b> days · in <b>{a.missingIn}</b> · out <b>{a.missingOut}</b></> : none}
        />
        <Card
          label="Decisions waiting"
          bad={old > data.assumptions.waitingAlertDays}
          tip={tipOf(
            'Decisions waiting', <>Requests waiting for HR or a manager.<br />Red after {data.assumptions.waitingAlertDays} days.</>)}
          value={<Count value={dw.waiting} format={(v) => String(Math.round(v))} />}
          viz={
            <svg className={cx('clk')} viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path className={cx('hand')} d="M12 12V7" />
              <path d="M12 12h3.5" />
            </svg>
          }
          sub={dw.waiting ? <>oldest <b>{old} days</b> · avg <b>{dw.avgDaysToDecide == null ? DASH : dw.avgDaysToDecide.toFixed(1)}</b> to decide</> : 'Nothing waiting'}
        />
        <Card
          label="Days final this month"
          tip={tipOf('Days final this month', 'This month’s days that are checked and done.')}
          value={<Count value={rd} format={(v) => `${Math.floor(v)}%`} />}
          viz={<div className={cx('pbar')}><i style={{ width: rd == null ? 0 : `${rd}%` }} /></div>}
          sub={rd == null ? NOT_PROCESSED : <>{k.ready.monthLabel.split(' ')[0]} · <b>{k.ready.toCheck}</b> days to resolve</>}
        />
      </Group>
    </section>
  );
}
