'use client';

// Ticket analytics: a port of the owner's design (its colsT and hb SVG chart
// functions, same geometry, classes and animations). Rows are added up on the
// server; the browser only draws them.
import { Chart, ChartCard, Legend } from '@/components/hr-management/people/people-charts';
import { rangeLabel } from '@/components/hr-management/people/people-range';
import { TipBody, useTip } from '@/components/hr-management/people/people-ui';
import { nice } from '@/components/hr-management/attendance/attendance-ui';
import type { TicketsAnalyticsData, TicketsFilters } from './tickets-types';
import { HRS, IN, STATUS_LABEL, axisMonth, hr, longMonth } from './tickets-query';
import { Empty, Sec, tx } from './tickets-ui';

const delay = (ms: number) => ({ animationDelay: `${ms}ms` });
const tipRows = (vals: string[], names: string[], colors: string[]) => vals.map((v, j) => [v, names[j], colors[j]] as [string, string, string]);

// ── column chart (design colsT) ─────────────────────────────────────────────
export interface ColsProps {
  label: string;
  labels: string[];
  /** Tooltip titles, one per column. */
  titles: string[];
  /** A null value draws no bar and shows "—" in the tooltip (never 0). */
  series: Array<Array<number | null>>;
  colors: string[];
  names: string[];
  fmt?: (v: number) => string;
  stack?: boolean;
  /** A dashed reference line (e.g. a 2-day target). */
  refValue?: number | null;
  refLabel?: string;
  H?: number;
  /** Index of the month not over yet (drawn faded), or -1. */
  prov?: number;
}

export function ColsT({ label, labels, titles, series: raw, colors, names, fmt = (v) => String(v), stack = false, refValue = null, refLabel = '', H = 200, prov = -1 }: ColsProps) {
  const tipProps = useTip();
  return (
    <Chart label={label}>
      {(W) => {
        const pl = 40;
        const pb = 24;
        const pt = 20;
        const n = labels.length;
        const gw = (W - pl) / n;
        const series = raw.map((x) => x.map((v) => v ?? 0));
        const k = series.length;
        const tot = labels.map((_, i) => series.reduce((a, s) => a + s[i], 0));
        const mx = nice(Math.max(1, refValue ?? 0, stack ? Math.max(...tot) : Math.max(...series.flat())) * 1.15);
        const sc = (v: number) => ((H - pb - pt) * v) / mx;
        const bw = stack ? Math.min(30, gw * 0.5) : Math.min(18, gw * 0.3);
        return (
          <svg className={tx('c')} viewBox={`0 0 ${W} ${H}`}>
            {[0, mx / 2, mx].map((v) => {
              const y = H - pb - sc(v);
              return (
                <g key={v}>
                  <line x1={pl} x2={W} y1={y} y2={y} stroke="var(--line2)" />
                  <text className={tx('ax')} x={pl - 6} y={y + 4} textAnchor="end">{fmt(Math.round(v * 10) / 10)}</text>
                </g>
              );
            })}
            {labels.map((l, i) => {
              const cx = pl + gw * i + gw / 2;
              const pv = i === prov;
              const tip = <TipBody label={titles[i] + (pv ? ' · month not over' : '')} rows={tipRows(raw.map((x) => (x[i] == null ? '—' : fmt(x[i]!))), names, colors)} />;
              let y = H - pb;
              const st = { ...delay(i * 25), opacity: pv ? 0.55 : 1 };
              return (
                <g key={`${l}-${i}`}>
                  <rect x={cx - gw / 2} y={pt} width={gw} height={H - pb - pt} fill="transparent" {...tipProps(tip)} />
                  {series.map((x, j) => {
                    const v = x[i];
                    if (!v) return null;
                    const h = sc(v);
                    if (stack) {
                      const top = y - h;
                      y -= h;
                      return <rect key={j} className={tx('bar', 'grow', 'up-o')} style={st} x={cx - bw / 2} y={top} width={bw} height={Math.max(0, h - 2)} rx={3} fill={colors[j]} {...tipProps(tip)} />;
                    }
                    const x0 = cx - (k * bw + (k - 1) * 3) / 2 + j * (bw + 3);
                    const yy = H - pb - h;
                    return (
                      <g key={j}>
                        <path className={tx('bar', 'grow', 'up-o')} style={st} d={`M${x0},${H - pb}V${yy + 3}q0-3 3-3h${bw - 6}q3 0 3 3V${H - pb}z`} fill={colors[j]} {...tipProps(tip)} />
                        {n <= 8 && <text className={tx('vl')} x={x0 + bw / 2} y={yy - 5} textAnchor="middle" style={{ fontSize: 10.5 }}>{fmt(v)}</text>}
                      </g>
                    );
                  })}
                  {stack && n <= 12 && tot[i] > 0 && <text className={tx('vl')} x={cx} y={y - 6} textAnchor="middle">{fmt(tot[i])}</text>}
                  {(gw >= 46 || i % 2 === 0) && <text className={tx('ax')} x={cx} y={H - 6} textAnchor="middle">{l}</text>}
                </g>
              );
            })}
            {refValue != null && (
              <g>
                <line x1={pl} x2={W} y1={H - pb - sc(refValue)} y2={H - pb - sc(refValue)} stroke="var(--text)" strokeWidth={1.5} strokeDasharray="4 3" />
                <text x={W - 4} y={H - pb - sc(refValue) - 5} textAnchor="end" style={{ fontSize: 11, fontWeight: 700, fill: 'var(--text)' }}>{refLabel}</text>
              </g>
            )}
          </svg>
        );
      }}
    </Chart>
  );
}

// ── horizontal bars (design hb) ──────────────────────────────────────────────
export interface HbProps {
  label: string;
  rows: Array<[string, number[]]>;
  colors: string[];
  names: string[];
  fmt?: (v: number) => string;
  /** A note after each row's total (hidden on narrow charts). */
  right?: string[] | null;
  /** Per-row colours (e.g. "General" in grey). */
  rowColors?: string[][] | null;
}

export function Hb({ label, rows, colors, names, fmt = (v) => String(v), right = null, rowColors = null }: HbProps) {
  const tipProps = useTip();
  return (
    <Chart label={label}>
      {(W) => {
        const nar = W < 520;
        const lw = Math.round(Math.min(W * 0.42, Math.max(70, ...rows.map((r) => String(r[0]).length * (nar ? 6 : 6.8) + 16))));
        const rh = 40;
        const totals = rows.map((r) => r[1].reduce((a, b) => a + b, 0));
        const mx = Math.max(1e-9, ...totals) * 1.15;
        const u = (W - lw - (right && !nar ? 150 : 50)) / mx;
        const note = nar ? null : right;
        return (
          <svg className={tx('c')} viewBox={`0 0 ${W} ${rows.length * rh + 6}`}>
            {rows.map(([name, parts], i) => {
              const y = i * rh + 8;
              const cl = rowColors ? rowColors[i] ?? colors : colors;
              const tip = <TipBody label={name} rows={tipRows(parts.map(fmt), names, cl)} />;
              let x = lw;
              return (
                <g key={`${name}-${i}`}>
                  <text x={lw - 12} y={y + 14} textAnchor="end" style={{ fontSize: nar ? 11 : 12, fontWeight: 600, fill: 'var(--text)' }}>{name}</text>
                  <rect x={0} y={y - 6} width={W} height={rh - 4} fill="transparent" {...tipProps(tip)} />
                  {parts.map((v, j) => {
                    if (!v) return null;
                    const w = v * u;
                    const x0 = x;
                    x += w;
                    return (
                      <g key={j}>
                        <rect className={tx('bar', 'growx')} style={delay(i * 50)} x={x0} y={y} width={Math.max(2, w - 2)} height={20} rx={4} fill={cl[j]} {...tipProps(tip)} />
                        {parts.length > 1 && w > 26 && (
                          <text x={x0 + w / 2 - 1} y={y + 14} textAnchor="middle" style={{ fontSize: 10.5, fontWeight: 700, fill: /s5|s3/.test(cl[j]) ? 'var(--s1)' : '#fff', pointerEvents: 'none' }}>{fmt(v)}</text>
                        )}
                      </g>
                    );
                  })}
                  <text className={tx('vl')} x={x + 8} y={y + 15}>
                    {fmt(totals[i])}
                    {note?.[i] ? <tspan style={{ fill: 'var(--muted)', fontWeight: 500 }}> {note[i]}</tspan> : null}
                  </text>
                </g>
              );
            })}
          </svg>
        );
      }}
    </Chart>
  );
}

// ── the view ────────────────────────────────────────────────────────────────
const NRY: Array<[string, string]> = [
  ['Outputs delivered', 'Needs output type and quantity on each ticket'],
  ['Estimate vs actual', 'Needs an estimate when the ticket is planned'],
  ['On-time delivery', 'Needs due dates set when work is planned, not on the day'],
  ['Rework', 'Needs “sent back after review” to be recorded'],
  ['Hours by account and project', 'Needs account and project on each ticket'],
];

const days = (v: number) => `${v}d`;

export function TicketsAnalytics({ data, filters }: { data: TicketsAnalyticsData; filters: TicketsFilters }) {
  const c = data.charts;
  const months = c.hoursByMonth.map((m) => m.month);
  const labels = months.map((m, i) => axisMonth(m, i === 0));
  const titles = months.map(longMonth);
  const prov = c.hoursByMonth.findIndex((m) => m.partial);
  const right = rangeLabel(months[0] ?? filters.from, filters.to);
  const none = months.length === 0 || (data.kpis.hoursTracked.hours == null && data.kpis.finished.finished == null);
  const openTotal = c.openByStatusAge.reduce((s, r) => s + r.buckets.reduce((a, b) => a + b, 0), 0);

  return (
    <div>
      <Sec title="Work done" right={right} />
      <div className={tx('g2')}>
        <ChartCard title="Hours tracked by month" info="Timer hours on tickets each month. Faded bar = month not over." right={<span className={tx('sub')}>Hours</span>}>
          {none ? <Empty h={200} /> : <ColsT label="Hours tracked by month" labels={labels} titles={titles} series={[c.hoursByMonth.map((m) => hr(m.hours))]} colors={['var(--s2)']} names={['hours tracked']} fmt={HRS} prov={prov} />}
        </ChartCard>
        <ChartCard title="Started and finished by month" info="Tickets started (created) and finished (reached Done) each month. Are we finishing as many as we start?" right={<Legend items={[['Started', 'var(--s5)'], ['Finished', 'var(--s1)']]} />}>
          {none ? <Empty h={200} /> : (
            <ColsT
              label="Tickets started and finished by month"
              labels={labels}
              titles={titles}
              series={[c.startedFinishedByMonth.map((m) => m.started), c.startedFinishedByMonth.map((m) => m.finished)]}
              colors={['var(--s5)', 'var(--s1)']}
              names={['started', 'finished']}
              prov={prov}
            />
          )}
        </ChartCard>
      </div>
      <div className={tx('g2', 'mt')}>
        <ChartCard title="Hours by department" info="Timer hours per department in the dates picked. Per person a month = hours ÷ everyone in that department (in view, logged time or not) ÷ months with ticket data." right={<span className={tx('sub')}>Hours · per person a month</span>}>
          {none || c.hoursByDepartment.length === 0 ? <Empty h={200} /> : (
            <Hb
              label="Hours by department"
              rows={c.hoursByDepartment.map((d) => [d.department, [hr(d.hours)]])}
              colors={['var(--s2)']}
              names={['hours']}
              fmt={HRS}
              right={c.hoursByDepartment.map((d) => (d.perPersonMonth == null ? '' : `· ${HRS(d.perPersonMonth)} h per person a month (${d.people} ${d.people === 1 ? 'person' : 'people'})`))}
            />
          )}
        </ChartCard>
        <ChartCard title="Hours by work type" info="Timer hours by the work type chosen on the ticket. “General” means no real type was picked." right={<span className={tx('sub')}>Hours · share</span>}>
          {none || c.hoursByWorkType.length === 0 ? <Empty h={200} /> : (
            <Hb
              label="Hours by work type"
              rows={c.hoursByWorkType.map((w) => [w.workType, [hr(w.hours)]])}
              colors={['var(--s2)']}
              names={['hours']}
              fmt={HRS}
              right={c.hoursByWorkType.map((w) => `· ${Math.round(w.share)}%`)}
              rowColors={c.hoursByWorkType.map((w) => [w.isGeneral ? 'var(--s6)' : 'var(--s2)'])}
            />
          )}
        </ChartCard>
      </div>

      <Sec title="Flow and reviews" right={right} />
      <div className={tx('g2')}>
        <ChartCard
          title="Open tickets by status and age"
          info="Every open ticket right now, by status and how long since it was raised. Old tickets are where work is stuck."
          right={<Legend items={[['Under 2 days', 'var(--s5)'], ['2–7 days', 'var(--s3)'], ['8–30 days', 'var(--s2)'], ['Over 30 days', 'var(--s1)']]} />}
        >
          {openTotal === 0 ? <Empty h={170} /> : (
            <Hb
              label="Open tickets by status and age"
              rows={c.openByStatusAge.map((r) => [STATUS_LABEL[r.status], [...r.buckets]])}
              colors={['var(--s5)', 'var(--s3)', 'var(--s2)', 'var(--s1)']}
              names={['under 2 days', '2–7 days', '8–30 days', 'over 30 days']}
            />
          )}
        </ChartCard>
        <ChartCard title="Waiting for review by reviewer" info="Tickets waiting for each reviewer right now, A to Z. Over 2 days needs a nudge." right={<Legend items={[['Up to 2 days', 'var(--s2)'], ['Over 2 days', 'var(--s4)']]} />}>
          {c.waitingByReviewer.length === 0 ? <Empty h={170} /> : (
            <Hb
              label="Waiting for review by reviewer"
              rows={c.waitingByReviewer.map((r) => [r.reviewer, [r.upToTwoDays, r.overTwoDays]])}
              colors={['var(--s2)', 'var(--s4)']}
              names={['up to 2 days', 'over 2 days']}
              right={c.waitingByReviewer.map((r) => (r.includesOwnWork ? '· includes own work' : ''))}
            />
          )}
        </ChartCard>
      </div>
      <div className={tx('g2', 'mt')}>
        <ChartCard title="Approvals by month" info="Approvals each month: by another person, or by the person who did the work." right={<Legend items={[['By another person', 'var(--s2)'], ['Self-approved', 'var(--s4)']]} />}>
          {none ? <Empty h={200} /> : (
            <ColsT
              label="Approvals by month"
              labels={labels}
              titles={titles}
              series={[c.approvalsByMonth.map((m) => m.byAnother), c.approvalsByMonth.map((m) => m.selfApproved)]}
              colors={['var(--s2)', 'var(--s4)']}
              names={['by another person', 'self-approved']}
              stack
              prov={prov}
            />
          )}
        </ChartCard>
        <ChartCard title="Time to review" info="Average days from “sent for review” to approval, each month. Dashed line = 2-day target." right={<span className={tx('sub')}>Days</span>}>
          {none ? <Empty h={200} /> : (
            <ColsT
              label="Average days to review by month"
              labels={labels}
              titles={titles}
              series={[c.timeToReview.map((m) => m.days)]}
              colors={['var(--s2)']}
              names={['avg days to review (by another person)']}
              fmt={days}
              refValue={2}
              refLabel="Target 2 days"
              prov={prov}
            />
          )}
        </ChartCard>
      </div>

      <Sec title="Not recorded yet" right="needs new ticket fields" />
      <ChartCard title="What we can't show yet" info="These answers need fields the ticket form doesn't have today. Each card appears once the field is filled." right={<span className={tx('sub')}>Shown when the field exists</span>}>
        <div className={tx('nry')}>
          {NRY.map(([b, s]) => <div key={b}><b>{b}</b><span>{s}</span></div>)}
        </div>
      </ChartCard>
    </div>
  );
}
