'use client';

// Attendance analytics: a port of the owner's design (its SVG chart functions).
// Rows are counted on the server; the browser only draws them. Each chart has
// a hidden table as its text alternative. Removed by the owner: the two leave
// reason charts (reasons are free text) and anything about work from home.
import type { ReactNode } from 'react';
import type { Agg, AttendanceTabData, GroupRow, TrendBucket } from './attendance-types';
import { DASH, Empty, NOT_PROCESSED, NO_MATCH, attP, cx, leaveDays, nice, pct1, useTermProps } from './attendance-ui';
import { Chart, ChartCard, HiddenTable, Includes, Legend } from '../people/people-charts';
import { TOO_FEW } from '../people/people-format';
import { rangeLabel } from '../people/people-range';
import { TipBody, useTip } from '../people/people-ui';

const lwf = (W: number) => Math.round(Math.min(140, Math.max(120, W * 0.3)));
const delay = (ms: number) => ({ animationDelay: `${ms}ms` });
const AWAY: Array<[string, 'paid' | 'unpaid' | 'noShow', string]> = [
  ['Paid leave', 'paid', 'var(--s3)'],
  ['Unpaid leave', 'unpaid', 'var(--s4)'],
  ['No-show', 'noShow', 'var(--alert)'],
];
const away = (a: Agg, k: 'paid' | 'unpaid' | 'noShow') => (k === 'paid' ? a.paidLeave + a.unsettledLeave : k === 'unpaid' ? a.unpaidLeave : a.noShow);
const n1 = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

function awayTip(title: string, a: Agg, per = 1, unit = 'days') {
  return (
    <TipBody
      label={title}
      rows={[
        [`${attP(a).toFixed(1)}%`, 'attendance'],
        [`${Math.round(a.inDays + a.halfDays / 2)} of ${a.eligible}`, 'days in'],
        ...AWAY.map(([n, k, c]) => [`${(away(a, k) / per).toFixed(per === 1 ? 0 : 1)} ${unit}`, n, c] as [string, string, string]),
      ]}
    />
  );
}

// ── Trends ──────────────────────────────────────────────────────────────────
function TrendChart({ buckets, target }: { buckets: TrendBucket[]; target: number }) {
  const tipProps = useTip();
  return (
    <Chart label="Attendance by month">
      {(W) => {
        const pl = 40;
        const H = 230;
        const pt = 26;
        const pb = 28;
        const n = buckets.length;
        const gw = (W - pl) / n;
        const lo = 80;
        const hi = 100;
        const y = (v: number) => H - pb - ((H - pb - pt) * (Math.max(lo, Math.min(hi, v)) - lo)) / (hi - lo);
        const pts = buckets.map((b, i) => [pl + gw * i + gw / 2, y(attP(b.agg))] as const);
        return (
          <svg className={cx('c')} viewBox={`0 0 ${W} ${H}`}>
            {[80, 85, 90, 95, 100].map((v) => (
              <g key={v}>
                <line x1={pl} x2={W} y1={y(v)} y2={y(v)} stroke={v === target ? 'var(--alert)' : 'var(--line2)'} strokeDasharray={v === target ? '4 3' : undefined} />
                <text className={cx('ax')} x={pl - 6} y={y(v) + 4} textAnchor="end">{v}%</text>
              </g>
            ))}
            <path d={`M${pts[0][0]},${H - pb} ${pts.map((q) => `L${q[0]},${q[1]}`).join(' ')} L${pts[n - 1][0]},${H - pb}Z`} fill="var(--s2)" fillOpacity=".08" />
            <polyline className={cx('fade')} points={pts.map((q) => q.join(',')).join(' ')} fill="none" stroke="var(--s2)" strokeWidth="2.5" strokeLinejoin="round" />
            {buckets.map((b, i) => {
              const [x, yy] = pts[i];
              const at = attP(b.agg);
              const low = at < target;
              const tip = (
                <TipBody
                  label={b.label}
                  rows={[[`${at.toFixed(1)}%`, 'attendance'], [`${Math.round(b.agg.inDays + b.agg.halfDays / 2)} of ${b.agg.eligible}`, 'days in'], ...(b.provisional ? [['Provisional', 'month not closed'] as [string, string]] : [])]}
                />
              );
              return (
                <g key={b.key}>
                  <rect x={x - gw / 2} y={pt} width={gw} height={H - pb - pt} fill="transparent" {...tipProps(tip)} />
                  <circle cx={x} cy={yy} r={5} fill={b.provisional ? '#fff' : low ? 'var(--alert)' : 'var(--s2)'} stroke={b.provisional ? (low ? 'var(--alert)' : 'var(--s2)') : '#fff'} strokeWidth="2" {...tipProps(tip)} />
                  {n <= 12 && gw > 34 && (
                    <text className={cx('vl')} x={x} y={yy - 10} textAnchor="middle" style={{ fill: low ? 'var(--alert)' : 'var(--text)' }}>{at.toFixed(1)}</text>
                  )}
                  {(n <= 12 || i % 2 === 0) && <text className={cx('ax')} x={x} y={H - 8} textAnchor="middle">{b.label}</text>}
                </g>
              );
            })}
          </svg>
        );
      }}
    </Chart>
  );
}

function AwayChart({ buckets }: { buckets: TrendBucket[] }) {
  const tipProps = useTip();
  return (
    <Chart label="Leave and no-shows by month">
      {(W) => {
        const pl = 34;
        const pr = 96;
        const H = 230;
        const pt = 20;
        const pb = 28;
        const n = buckets.length;
        const gw = (W - pl - pr) / n;
        const mx = nice(Math.max(1, ...buckets.flatMap((b) => AWAY.map(([, k]) => away(b.agg, k)))) * 1.15);
        const y = (v: number) => H - pb - ((H - pb - pt) * v) / mx;
        const X = (i: number) => pl + gw * i + gw / 2;
        const last = buckets[n - 1]?.provisional && n > 1;
        const ends = AWAY.map(([nm, k, c]) => [y(away(buckets[n - 1].agg, k)), nm, c, away(buckets[n - 1].agg, k)] as [number, string, string, number]).sort((p, q) => p[0] - q[0]);
        let prevY = -99;
        return (
          <svg className={cx('c')} viewBox={`0 0 ${W} ${H}`}>
            {[0, mx / 2, mx].map((v) => (
              <g key={v}>
                <line x1={pl} x2={W - pr + 10} y1={y(v)} y2={y(v)} stroke="var(--line2)" />
                <text className={cx('ax')} x={pl - 6} y={y(v) + 4} textAnchor="end">{Math.round(v)}</text>
              </g>
            ))}
            {buckets.map((b, i) => {
              const tip = <TipBody label={b.label} rows={[...AWAY.map(([nm, k, c]) => [`${n1(away(b.agg, k))} days`, nm, c] as [string, string, string]), ...(b.provisional ? [['Provisional', 'month not closed'] as [string, string]] : [])]} />;
              return (
                <g key={b.key}>
                  <rect x={X(i) - gw / 2} y={pt} width={gw} height={H - pb - pt} fill="transparent" {...tipProps(tip)} />
                  {(n <= 12 || i % 2 === 0) && <text className={cx('ax')} x={X(i)} y={H - 8} textAnchor="middle">{b.label}</text>}
                </g>
              );
            })}
            {AWAY.map(([nm, k, c]) => {
              const pts = buckets.map((b, i) => [X(i), y(away(b.agg, k))] as const);
              const solid = last ? pts.slice(0, -1) : pts;
              return (
                <g key={k}>
                  <polyline className={cx('fade')} points={solid.map((q) => q.join(',')).join(' ')} fill="none" stroke={c} strokeWidth="2.5" strokeLinejoin="round" />
                  {last && <line x1={pts[n - 2][0]} y1={pts[n - 2][1]} x2={pts[n - 1][0]} y2={pts[n - 1][1]} stroke={c} strokeWidth="2.5" strokeDasharray="4 3" />}
                  {pts.map(([x, yy], i) => (
                    <circle key={i} cx={x} cy={yy} r={3.5} fill={c} stroke="#fff" strokeWidth="1.5" {...tipProps(<TipBody label={`${buckets[i].label} · ${nm}`} rows={[[`${n1(away(buckets[i].agg, k))} days`, nm, c]]} />)} />
                  ))}
                </g>
              );
            })}
            {ends.map((e) => {
              const yy = Math.max(e[0], prevY + 16);
              prevY = yy;
              return (
                <text key={e[1]} x={W - pr + 16} y={yy + 4} style={{ fontSize: 12, fontWeight: 700, fill: e[2] === 'var(--s3)' ? '#0F8A63' : e[2] }}>
                  {e[1]} {n1(e[3])}
                </text>
              );
            })}
          </svg>
        );
      }}
    </Chart>
  );
}

// ── Departments ─────────────────────────────────────────────────────────────
type ShownGroup = GroupRow & { agg: Agg; people: number };

function DepChart({ rows, target }: { rows: GroupRow[]; target: number }) {
  const tipProps = useTip();
  const G = rows.filter((g) => g.agg && g.people) as ShownGroup[];
  const few = rows.filter((g) => g.hidden);
  return (
    <>
      {G.length > 0 && <Chart label="Attendance and leave by department">
        {(W) => {
          const nar = W < 560;
          const lw = nar ? 0 : Math.max(lwf(W), rows.some((g) => g.includes) ? 186 : 0); // room for the merged row's name
          const aw = 72;
          const rh = nar ? 70 : 44;
          const x0 = lw + aw + 12;
          const bw0 = W - x0 - 60;
          const mx = Math.max(0.1, ...G.map((g) => (away(g.agg, 'paid') + g.agg.unpaidLeave + g.agg.noShow) / g.people)) * 1.1;
          const u = bw0 / mx;
          return (
            <svg className={cx('c')} viewBox={`0 0 ${W} ${G.length * rh + 30}`}>
              <text x={lw + aw} y={14} textAnchor="end" style={{ fontSize: 11.5, fontWeight: 700, fill: 'var(--muted)' }}>Attendance</text>
              <text x={x0} y={14} style={{ fontSize: 11.5, fontWeight: 700, fill: 'var(--muted)' }}>Paid leave, unpaid leave and no-shows per person</text>
              {G.map((g, i) => {
                const y = 30 + i * rh + (nar ? 18 : 0);
                const tip = awayTip(`${g.label} · ${g.people} people`, g.agg, g.people, 'days per person');
                const at = attP(g.agg);
                const bad = at < target;
                let x = x0;
                let tot = 0;
                return (
                  <g key={g.key}>
                    <rect x={0} y={y - (nar ? 24 : 8)} width={W} height={rh - 4} fill="transparent" {...tipProps(tip)} />
                    {nar ? (
                      <text x={0} y={y - 8} style={{ fontSize: 12.5, fontWeight: 700, fill: 'var(--text)' }}>{g.label}</text>
                    ) : (
                      <text x={lw - 12} y={y + 15} textAnchor="end" style={{ fontSize: 12.5, fontWeight: 600, fill: 'var(--text)' }}>{g.label}</text>
                    )}
                    <rect x={lw + aw - 62} y={y} width={62} height={22} rx={11} fill={bad ? '#FDEEEE' : '#E7F4EE'} />
                    <text x={lw + aw - 31} y={y + 15} textAnchor="middle" style={{ fontSize: 12, fontWeight: 700, fill: bad ? 'var(--alert)' : 'var(--s1)' }}>{at.toFixed(1)}%</text>
                    {AWAY.map(([, k, col]) => {
                      const v = away(g.agg, k) / g.people;
                      if (!v) return null;
                      const w = v * u;
                      tot += v;
                      const xs = x;
                      x += w;
                      return (
                        <g key={k}>
                          <rect className={cx('bar', 'growx')} x={xs} y={y} width={Math.max(1, w - 1.5)} height={22} rx={3} fill={col} {...tipProps(tip)} />
                          {w > 34 && <text x={xs + w / 2} y={y + 15} textAnchor="middle" style={{ fontSize: 11, fontWeight: 700, fill: k === 'paid' ? '#054A37' : '#fff', pointerEvents: 'none' }}>{v.toFixed(1)}</text>}
                        </g>
                      );
                    })}
                    <text className={cx('vl')} x={x + 8} y={y + 15}>{tot.toFixed(1)}</text>
                  </g>
                );
              })}
            </svg>
          );
        }}
      </Chart>}
      <Includes rows={rows} />
      {few.length > 0 && <div className={cx('scale')}>{TOO_FEW}: {few.map((g) => `${g.label} (${g.people})`).join(', ')}</div>}
      <div className={cx('scale')}>Attendance % on the left (red when under {target}%). Bars: days per person of paid leave, unpaid leave and no-shows in these dates.</div>
      <HiddenTable
        caption="Attendance and leave by department"
        head={['Department', 'People', 'Attendance %', 'Paid leave / person', 'Unpaid leave / person', 'No-shows / person']}
        rows={[
          ...G.map((g) => [g.label, g.people, pct1(attP(g.agg)), (away(g.agg, 'paid') / g.people).toFixed(1), (g.agg.unpaidLeave / g.people).toFixed(1), (g.agg.noShow / g.people).toFixed(1)]),
          ...few.map((g) => [g.label, g.people, 'hidden', 'hidden', 'hidden', 'hidden']),
        ]}
      />
    </>
  );
}

/** The design's comparison table (gender, employment type). */
function CmpTable({ rows, note }: { rows: GroupRow[]; note: string }) {
  const R: Array<[string, (g: ShownGroup) => number, number, ('min' | 'max')?]> = [
    ['People', (g) => g.people, 0],
    ['Attendance %', (g) => attP(g.agg), 1, 'min'],
    ['Leave days / person', (g) => leaveDays(g.agg) / g.people, 1, 'max'],
    ['No-shows / person', (g) => g.agg.noShow / g.people, 1, 'max'],
    ['Late days / person', (g) => g.agg.late / g.people, 1, 'max'],
  ];
  return (
    <>
      <div className={cx('tw')}>
        <table className={cx('gtab')}>
          <thead>
            <tr><th />{rows.map((g) => <th key={g.key} className={cx('n')}>{g.label}</th>)}</tr>
          </thead>
          <tbody>
            {R.map(([label, f, dec, w]) => {
              const vals = rows.map((g) => (g.agg && g.people ? f(g as ShownGroup) : null));
              const known = vals.filter((v): v is number => v != null);
              const ext = w === 'min' ? Math.min(...known) : Math.max(...known);
              return (
                <tr key={label}>
                  <td><b>{label}</b></td>
                  {vals.map((v, i) => (
                    <td key={rows[i].key} className={cx('n')}>
                      {v == null ? (rows[i].hidden ? <span className={cx('hidn')} title={TOO_FEW}>Hidden</span> : DASH) : w && known.length > 1 && v === ext ? <b style={{ color: 'var(--alert)' }}>{dec ? v.toFixed(1) : v}</b> : dec ? v.toFixed(1) : v}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Includes rows={rows} />
      <div className={cx('scale')}>{note}</div>
    </>
  );
}

// ── Punches and corrections ────────────────────────────────────────────────
function PunchChart({ rows }: { rows: AttendanceTabData['punches'] }) {
  const tipProps = useTip();
  const colors = ['var(--s3)', 'var(--s4)'];
  const names = ['missing punch-ins', 'missing punch-outs'];
  const ser = [rows.map((r) => r.missingIn), rows.map((r) => r.missingOut)];
  return (
    <Chart label="Missing punches by month">
      {(W) => {
        const H = 190;
        const pl = 34;
        const pb = 24;
        const pt = 18;
        const n = rows.length;
        const gw = (W - pl) / n;
        const k = ser.length;
        const mx = nice(Math.max(1, ...ser.flat()) * 1.1);
        const sc = (v: number) => ((H - pb - pt) * v) / mx;
        const bw = Math.min(16, gw * 0.32);
        return (
          <svg className={cx('c')} viewBox={`0 0 ${W} ${H}`}>
            {[0, mx / 2, mx].map((v) => {
              const y = H - pb - sc(v);
              return (
                <g key={v}>
                  <line x1={pl} x2={W} y1={y} y2={y} stroke="var(--line2)" />
                  <text className={cx('ax')} x={pl - 6} y={y + 4} textAnchor="end">{Math.round(v * 10) / 10}</text>
                </g>
              );
            })}
            {rows.map((r, i) => {
              const cxp = pl + gw * i + gw / 2;
              const tip = <TipBody label={r.label} rows={ser.map((x, j) => [x[i], names[j], colors[j]] as [number, string, string])} />;
              return (
                <g key={r.key}>
                  <rect x={cxp - gw / 2} y={pt} width={gw} height={H - pb - pt} fill="transparent" {...tipProps(tip)} />
                  {ser.map((x, j) => {
                    const h = Math.max(0, sc(x[i]));
                    const x0 = cxp - (k * bw + (k - 1) * 2) / 2 + j * (bw + 2);
                    const yy = H - pb - h;
                    return (
                      <g key={j}>
                        <path className={cx('bar', 'grow', 'up-o')} style={delay(i * 25)} d={`M${x0},${H - pb}V${yy + 3}q0-3 3-3h${bw - 6}q3 0 3 3V${H - pb}z`} fill={colors[j]} {...tipProps(tip)} />
                        {n <= 12 && x[i] > 0 && <text className={cx('vl')} x={x0 + bw / 2} y={yy - 4} textAnchor="middle" style={{ fontSize: 10.5 }}>{x[i]}</text>}
                      </g>
                    );
                  })}
                  {(gw >= 52 || i % 2 === 0) && <text className={cx('ax')} x={cxp} y={H - 6} textAnchor="middle">{r.label}</text>}
                </g>
              );
            })}
          </svg>
        );
      }}
    </Chart>
  );
}

function RowsChart({ label, rows, color, name }: { label: string; rows: Array<[string, number]>; color: string; name: string }) {
  const tipProps = useTip();
  return (
    <Chart label={label}>
      {(W) => {
        const lw = lwf(W);
        const rh = 40;
        const mx = Math.max(1, ...rows.map((r) => r[1])) * 1.12;
        const u = (W - lw - 50) / mx;
        return (
          <svg className={cx('c')} viewBox={`0 0 ${W} ${rows.length * rh + 4}`}>
            {rows.map(([n, v], i) => {
              const y = i * rh + 8;
              const w = v * u;
              const tip = <TipBody label={n} rows={[[String(v), name, color]]} />;
              return (
                <g key={n}>
                  <text x={lw - 12} y={y + 14} textAnchor="end" style={{ fontSize: 12, fontWeight: 600, fill: 'var(--text)' }}>{n}</text>
                  {v > 0 && <rect className={cx('bar', 'growx')} style={delay(i * 60)} x={lw} y={y} width={Math.max(1, w - 2)} height={20} rx={4} fill={color} {...tipProps(tip)} />}
                  <text className={cx('vl')} x={lw + (v > 0 ? w : 0) + 8} y={y + 15}>{v}</text>
                </g>
              );
            })}
          </svg>
        );
      }}
    </Chart>
  );
}

// ── the view ───────────────────────────────────────────────────────────────
/** The People legend, with the design's dotted underline and tip on Paid leave, Unpaid leave and No-show. */
function TermLegend({ items }: { items: Array<[string, string]> }) {
  const term = useTermProps();
  return (
    <div className={cx('lg')}>
      {items.map(([label, c]) => <span key={label} {...term(label)} style={{ ['--c' as string]: c }}>{label}</span>)}
    </div>
  );
}

function Sec({ title, right }: { title: string; right: string }) {
  return (
    <div className={cx('sec')}>
      <h2>{title}</h2>
      <span>{right}</span>
    </div>
  );
}

export function AttendanceAnalytics({ data }: { data: AttendanceTabData }) {
  const target = data.assumptions.targetPct.value;
  const rng = rangeLabel(data.range.fromMonth, data.range.toMonth);
  const ok = data.processed && data.matched;
  const none = data.processed ? NO_MATCH : NOT_PROCESSED;
  const B = data.trend.buckets.filter((b) => b.agg.expected > 0);
  const anyPunch = data.punches.some((r) => r.missingIn || r.missingOut);
  const corrections = data.corrections.reduce((s, c) => s + c.count, 0);
  const empty = (h = 150): ReactNode => <Empty text={none} h={h} />;

  return (
    <div>
      <Sec title="Trends" right={rng} />
      <div className={cx('g2')}>
        <ChartCard title="Attendance by month" info={`Days in ÷ working days each month. Axis from 80%. Red point = under ${target}%; hollow point = month not closed yet.`} right={<span className={cx('sub')}>Red line: {target}%</span>}>
          {ok && B.length ? <TrendChart buckets={B} target={target} /> : empty(230)}
          {ok && B.length > 0 && (
            <HiddenTable caption="Attendance by month" head={['Month', 'Attendance %', 'Days in', 'Days counted', 'Closed']} rows={B.map((b) => [b.label, pct1(attP(b.agg)), n1(b.agg.inDays + b.agg.halfDays / 2), b.agg.eligible, b.provisional ? 'No' : 'Yes'])} />
          )}
        </ChartCard>
        <ChartCard title="Leave and no-shows by month" info="Working days lost each month: paid leave, unpaid leave and no-shows. Dashed end = month not closed yet." right={<span className={cx('sub')}>Days</span>}>
          {ok && B.length ? <AwayChart buckets={B} /> : empty(230)}
          {ok && B.length > 0 && (
            <HiddenTable caption="Leave and no-shows by month" head={['Month', 'Paid leave', 'Unpaid leave', 'No-shows']} rows={B.map((b) => [b.label, n1(away(b.agg, 'paid')), n1(b.agg.unpaidLeave), b.agg.noShow])} />
          )}
        </ChartCard>
      </div>

      <Sec title="Who attends, who takes leave" right={rng} />
      <ChartCard
        title="Attendance and leave by department"
        info="How each department's working days were spent. The bar is 100% of working days; the right side lists paid leave, unpaid leave and absence as a share of working days."
        right={<TermLegend items={AWAY.map(([n, , c]) => [n, c])} />}
      >
        {ok && data.byDepartment.length ? <DepChart rows={data.byDepartment} target={target} /> : empty()}
      </ChartCard>
      <div className={cx('g2', 'mt')}>
        {data.byGender && (
          <ChartCard title="By gender" info={`Attendance % and leave days per person for each gender group. Groups under ${data.assumptions.smallGroupMin} people are hidden.`} right={<span className={cx('sub')}>HR and admins only</span>}>
            {ok && data.byGender.length ? (
              <CmpTable rows={data.byGender} note={`Red = lowest attendance or highest leave, absence or lateness · groups under ${data.assumptions.smallGroupMin} people hidden, with the next-smallest if needed so they can't be worked out · HR and admins only`} />
            ) : (
              empty()
            )}
          </ChartCard>
        )}
        <ChartCard title="By employment type" info="Attendance, leave, no-shows and lateness per person for each employment type." right={<span className={cx('sub')}>Per person</span>}>
          {ok && data.byType.length ? (
            <CmpTable rows={data.byType} note={`Red = lowest attendance or highest leave, absence or lateness · groups under ${data.assumptions.smallGroupMin} people hidden, with the next-smallest if needed so they can't be worked out${data.scope === 'COMPANY' ? ' · HR and admins only' : ''}`} />
          ) : (
            empty()
          )}
        </ChartCard>
      </div>

      <Sec title="Why people take leave" right={rng} />
      <section className={cx('card')}>
        <p className={cx('scale')} style={{ margin: 0 }}>Leave reasons are free text today, so they can&apos;t be grouped yet.</p>
      </section>

      <Sec title="Punches and corrections" right={rng} />
      <div className={cx('g2')}>
        <ChartCard title="Missing punches by month" info="Days with a missing punch-in or punch-out each month." right={<Legend items={[['Missing punch-in', 'var(--s3)'], ['Missing punch-out', 'var(--s4)']]} />}>
          {ok && anyPunch ? <PunchChart rows={data.punches.filter((_, i) => data.trend.buckets[i].agg.expected > 0)} /> : empty(190)}
          {ok && anyPunch && <HiddenTable caption="Missing punches by month" head={['Month', 'Missing punch-ins', 'Missing punch-outs']} rows={data.punches.map((r) => [r.label, r.missingIn, r.missingOut])} />}
        </ChartCard>
        <ChartCard title="Corrections by type" info="Attendance correction requests by what was wrong." right={<span className={cx('sub')}>Requests</span>}>
          {ok && corrections ? <RowsChart label="Corrections by type" rows={data.corrections.map((c) => [c.label, c.count])} color="var(--s2)" name="requests" /> : empty()}
          {ok && corrections > 0 && <HiddenTable caption="Corrections by type" head={['Type', 'Requests']} rows={data.corrections.map((c) => [c.label, c.count])} />}
        </ChartCard>
      </div>

      <Sec title="People" right="who stands out" />
      <ChartCard title="Who stands out" info="Top five people on each measure for the dates and filters picked. Full per-person numbers are in the Monthly register." right={<span className={cx('sub')}>Top 5 for the dates picked</span>}>
        <div className={cx('leads')}>
          {!ok ? (
            <Empty text={none} wide />
          ) : (
            data.leaders.map((l) => (
              <div key={l.key} className={cx('lb')}>
                <h4>{l.label}</h4>
                {l.rows.length ? (
                  l.rows.map((r, i) => (
                    <div key={r.personId}>
                      <span>{i + 1}. {r.name}</span>
                      <b>{r.display}</b>
                    </div>
                  ))
                ) : (
                  <div><span>No one</span><b>{DASH}</b></div>
                )}
              </div>
            ))
          )}
        </div>
      </ChartCard>
    </div>
  );
}
