'use client';

// The chart of the Productivity Timeline on the Sales CRM Dashboard (owner, 21 Dec 2026): one row per day, half-hour columns
// from 10 am to 8 pm, CRM time as bars and each saved action as a brick marker (design B). Rules: ./crm-model.ts.

import type { ReactNode } from 'react';
import { Fragment, useMemo } from 'react';
import c from './crm-timeline.module.css';
import { dayName, dur } from './model';
import type { TimelineV2Data } from './model';
import {
  CRM_BRICK, CRM_COLOR, CRM_COL_PX, CRM_GROUP, CRM_KINDS, CRM_MARKER_LINE, CRM_STEP, CRM_WINDOW,
  crmClock, crmDay, typeCounts,
} from './crm-model';
import type { CrmAction, CrmBar, CrmEvent, CrmKind, CrmMarker } from './crm-model';

export type SalesCrmTimelineData = TimelineV2Data & { crm?: Record<string, CrmEvent[]> };

const LABEL_PX = 140;
const MAX_BRICKS = 8;

type Props = {
  data: SalesCrmTimelineData;
  dates: string[];
  window?: [number, number] | null;
  kinds: Set<string>;
  tipOn: (node: ReactNode) => object;
};

export function SalesCrmTimelineChart({ data, dates, window, kinds, tipOn }: Props) {
  const [w0, w1] = window ?? CRM_WINDOW;
  const width = ((w1 - w0) / CRM_STEP) * CRM_COL_PX;
  const x = (m: number) => ((Math.min(Math.max(m, w0), w1) - w0) / (w1 - w0)) * width;
  const days = useMemo(() => dates.map((date) => ({ date, day: crmDay(data.days[date], data.crm?.[date]) })), [data, dates]);
  const ticks: number[] = [];
  for (let m = Math.ceil(w0 / CRM_STEP) * CRM_STEP; m <= w1; m += CRM_STEP) ticks.push(m);

  return (
    <div className={c.chart} style={{ width: LABEL_PX + width }}>
      <div className={c.axis} style={{ marginLeft: LABEL_PX, width }}>
        {ticks.map((m) => <span key={m} className={m % 60 ? undefined : c.hour} style={{ left: x(m) }}>{m % 60 ? crmClock(m).replace(/ (am|pm)$/, '') : crmClock(m)}</span>)}
      </div>
      {days.map(({ date, day }) => {
        const off = data.off[date];
        return (
          <div key={date} className={c.row}>
            <div className={c.label}>
              <b>{dayName(date)}</b>
              {day.s1 != null && day.s2 != null ? `${crmClock(day.s1)} to ${crmClock(day.s2)}` : off ? off.t || (off.k === 'hol' ? 'Holiday' : 'Weekly off') : 'Not logged in'}
            </div>
            <div className={c.track} style={{ width }}>
              {ticks.map((m) => <i key={m} className={`${c.grid} ${m % 60 ? c.half : ''}`} style={{ left: x(m) }} />)}
              {day.bars.filter((bar) => kinds.has(bar.kind) && bar.b > w0 && bar.a < w1).map((bar, i) => (
                <div key={`b${i}`} className={`${c.seg} ${bar.kind === 'untr' ? c.pill : ''}`}
                  style={{ left: x(bar.a), width: Math.max(2, x(bar.b) - x(bar.a)), background: CRM_COLOR[bar.kind] }}
                  {...tipOn(barTip(bar))} />
              ))}
              {day.markers.map((mk, i) => {
                const shown = mk.actions.filter((e) => kinds.has(e.kind));
                const mid = (mk.t0 + mk.t1) / 2;
                if (!shown.length || mid < w0 || mid > w1) return null;
                return (
                  <div key={`m${i}`} className={c.mk} style={{ left: x(mid) }} {...tipOn(markerTip({ ...mk, actions: shown }))}>
                    <i style={{ background: CRM_MARKER_LINE }} />
                    {shown.slice(0, MAX_BRICKS).map((e, j) => <b key={j} style={{ top: -7 - j * 5, background: CRM_BRICK[e.kind] }} />)}
                    {shown.length > MAX_BRICKS && <em style={{ top: -7 - MAX_BRICKS * 5 - 10 }}>+{shown.length - MAX_BRICKS}</em>}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** The legend: bars grouped by colour, then the three marker bricks. */
export function SalesCrmTimelineKey() {
  return (
    <div className={c.key} aria-label="What the colours mean">
      <div className={c.kh}>Bars (time spent)</div>
      {CRM_KINDS.map((k) => <span key={k.k}><i className={c.sw} style={{ background: k.color }} />{k.name}</span>)}
      <div className={c.kh}>Markers (moment saved, one brick per action)</div>
      {([['crm', 'CRM work'], ['so', 'Stage or owner change'], ['fu', 'Follow-up']] as const).map(([k, name]) => (
        <span key={k}><span className={c.kb}><i style={{ background: CRM_MARKER_LINE }} /><b style={{ background: CRM_BRICK[k] }} /></span>{name}</span>
      ))}
    </div>
  );
}

/** Day totals for the footer when one day is shown. */
export function salesCrmDayTotals(data: SalesCrmTimelineData, date: string) {
  const day = crmDay(data.days[date], data.crm?.[date]);
  return `${day.actions.length} CRM action${day.actions.length === 1 ? '' : 's'} · CRM time ${dur(day.totals.crm)} · Breaks ${dur(day.totals.brk)} · Meetings ${dur(day.totals.meet)} · Untracked ${dur(day.totals.untr)}`;
}

function Line({ children }: { children: ReactNode }) { return <span className={c.tm}>{children}</span>; }
const Sq = ({ kind }: { kind: CrmAction['kind'] | CrmKind }) => <i className={c.sq} style={{ background: kind === 'crm' || kind === 'so' || kind === 'fu' ? CRM_BRICK[kind] : CRM_COLOR[kind] }} />;

function counts(actions: CrmAction[]) {
  return <span className={c.counts}>{typeCounts(actions).map((t) => <Fragment key={t.type}><Sq kind={t.kind} />{t.type}: <strong>{t.n}</strong><br /></Fragment>)}</span>;
}
function actionLines(actions: CrmAction[]) {
  return actions.map((e, i) => <Line key={i}><Sq kind={e.kind} />{crmClock(e.t)} · {e.type}{e.company ? ` · ${e.company}` : ''}</Line>);
}
function one(e: CrmAction) {
  return <><b>{CRM_GROUP[e.g].name}: {e.type}</b>{crmClock(e.t)}{e.company && <Line>{e.company}</Line>}{e.detail && <Line>{e.detail}</Line>}</>;
}

function barTip(bar: CrmBar): ReactNode {
  const span = `${crmClock(bar.a)} to ${crmClock(bar.b)} · ${dur(bar.b - bar.a)}`;
  if (bar.kind === 'untr') return <><b>Untracked</b>{span}<Line>Logged in, but no CRM action, break or meeting.</Line></>;
  if (bar.kind === 'auto') return <><b>Not logged out</b>{span}<Line>The system closed the session.</Line></>;
  if (!bar.actions.length) return <><b>{bar.label}</b>{span}</>;
  if (bar.actions.length === 1) return <>{one(bar.actions[0])}<Line>Counted {dur(bar.b - bar.a)}, from {crmClock(bar.a)}</Line></>;
  return <><b>{bar.actions.length} actions</b>{span}{counts(bar.actions)}{actionLines(bar.actions)}</>;
}

function markerTip(mk: CrmMarker): ReactNode {
  if (mk.actions.length === 1) return one(mk.actions[0]);
  return <><b>{mk.actions.length} actions</b>{crmClock(mk.t0)}{mk.t1 - mk.t0 >= 0.5 ? ` to ${crmClock(mk.t1)}` : ''}{counts(mk.actions)}{actionLines(mk.actions)}</>;
}
