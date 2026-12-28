'use client';

// Team make-up and Movement. The drawing is a port of the owner's design (its
// SVG chart functions), because recharts cannot draw the rounded bar ends,
// value labels, the joined-above/left-below chart or the heatmap as designed.
// Rows are counted on the server; the browser only draws them. Each chart has
// a hidden table as its text alternative.
import type { ReactNode } from 'react';
import s from './people.module.css';
import type { PeopleTabData } from './people-types';
import { dayMonth, monthLabel, rangeLabel } from './people-range';
import { MIX_COLOUR, MIX_LABEL, MIX_ORDER, TOO_FEW } from './people-format';
import { Info, TipBody, useBoxWidth, useTip } from './people-ui';

const DASH = '—';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SHADES = ['#F1F4F2', '#BFE2D2', '#3FB58C', '#0B7A58', '#054A37'];
const LABEL_STYLE = { fontSize: 12, fontWeight: 600, fill: 'var(--text)' } as const;
const lwf = (W: number) => Math.round(Math.min(140, Math.max(120, W * 0.3)));
const signed = (n: number) => `${n > 0 ? '+' : ''}${n}`;
const delay = (ms: number) => ({ animationDelay: `${ms}ms` });

export function HiddenTable({ caption, head, rows }: { caption: string; head: string[]; rows: Array<Array<string | number>> }) {
  return (
    // A table ignores width: 1px, so the clipping box is a div around it.
    <div className={s.srOnly}>
      <table>
        <caption>{caption}</caption>
        <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export function ChartCard({ title, info, right, className = '', children }: { title: string; info: string; right?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`${s.card} ${className}`}>
      <div className={s.ch}>
        <h3>{title} <Info tip={info} /></h3>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Legend({ items }: { items: Array<[string, string]> }) {
  return (
    <div className={s.lg}>
      {items.map(([label, c]) => <span key={label} style={{ ['--c' as string]: c }}>{label}</span>)}
    </div>
  );
}

/** A box whose width drives the SVG, as the design's cw(). */
export function Chart({ label, children }: { label: string; children: (W: number) => ReactNode }) {
  const [ref, W] = useBoxWidth<HTMLDivElement>();
  return (
    <div ref={ref} role="img" aria-label={label}>
      {W != null && children(W)}
    </div>
  );
}

/** Room for the merged row's longer name. */
const labelWidth = (W: number, rows: Array<{ includes?: string[] }>) => (rows.some((r) => r.includes) ? Math.max(lwf(W), 158) : lwf(W));

/** Under a chart: what the merged row holds. */
export function Includes({ rows }: { rows: Array<{ label: string; includes?: string[] }> }) {
  const merged = rows.find((r) => r.includes);
  return merged ? <div className={s.scale}>{merged.label}: {merged.includes!.join(', ')}</div> : null;
}

// ── Team make-up ─────────────────────────────────────────────────────────────
function DeptHeadcount({ data }: { data: PeopleTabData }) {
  const tipProps = useTip();
  const rows = data.makeup.byDepartment;
  const parts = MIX_ORDER.filter((b) => b !== 'OTHER' || rows.some((d) => d.split.OTHER > 0));
  const mx = Math.max(1, ...rows.map((d) => d.total));
  return (
    <Chart label="Headcount by department, split by employment type">
      {(W) => {
        const lw = lwf(W);
        const rh = 40;
        return (
          <svg className={s.c} viewBox={`0 0 ${W} ${rows.length * rh + 4}`}>
            {rows.map((d, i) => {
              const y = i * rh + 8;
              let x = lw;
              return (
                <g key={d.id}>
                  <text x={lw - 12} y={y + 14} textAnchor="end" style={LABEL_STYLE}>{d.label}</text>
                  {parts.map((b) => {
                    const v = d.split[b];
                    if (!v) return null;
                    const w = ((W - lw - 46) * v) / mx;
                    const x0 = x;
                    x += w;
                    const tip = <TipBody label={d.label} rows={[[v, MIX_LABEL[b], MIX_COLOUR[b]], [`${Math.round((v / d.total) * 100)}%`, `of ${d.total}`]]} />;
                    return (
                      <g key={b}>
                        <rect className={`${s.bar} ${s.growx}`} style={delay(i * 60)} x={x0} y={y} width={Math.max(0, w - 2)} height={20} rx={4} fill={MIX_COLOUR[b]} {...tipProps(tip)} />
                        {w > 24 && (
                          <text x={x0 + (w - 2) / 2} y={y + 14} textAnchor="middle" style={{ fontSize: 11, fontWeight: 700, fill: b === 'INTERN' ? '#04261C' : '#fff', pointerEvents: 'none' }}>{v}</text>
                        )}
                      </g>
                    );
                  })}
                  <text className={s.vl} x={x + 8} y={y + 15} style={{ fontSize: 14 }}>{d.total}</text>
                </g>
              );
            })}
          </svg>
        );
      }}
    </Chart>
  );
}

function AgeGroups({ data }: { data: PeopleTabData }) {
  const tipProps = useTip();
  const groups = data.makeup.ageGroups.groups ?? [];
  const known = groups.reduce((a, g) => a + g.count, 0);
  const top = Math.max(0, ...groups.map((g) => g.count));
  const mx = Math.max(10, Math.ceil(top / 10) * 10);
  return (
    <Chart label="People by age group">
      {(W) => {
        const H = 180;
        const pb = 22;
        const pt = 16;
        const gw = W / Math.max(1, groups.length);
        const bw = Math.min(40, gw * 0.45);
        return (
          <svg className={s.c} viewBox={`0 0 ${W} ${H}`}>
            {[0, mx / 2, mx].map((v) => {
              const y = H - pb - ((H - pb - pt) * v) / mx;
              return <line key={v} x1={0} x2={W} y1={y} y2={y} stroke={v ? 'var(--line2)' : 'var(--line)'} />;
            })}
            {groups.map((g, i) => {
              const h = ((H - pb - pt) * g.count) / mx;
              const x = gw * i + gw / 2 - bw / 2;
              const y = H - pb - h;
              const tip = <TipBody label={g.label} rows={[[g.count, 'employees'], [known ? `${Math.round((g.count / known) * 100)}%` : DASH, 'of those with a date of birth']]} />;
              return (
                <g key={g.key}>
                  {g.count > 0 && (
                    <path
                      className={`${s.bar} ${s.grow} ${s['up-o']}`}
                      style={delay(i * 70)}
                      d={`M${x},${H - pb}V${y + 4}q0-4 4-4h${bw - 8}q4 0 4 4V${H - pb}z`}
                      fill={g.count === top ? 'var(--s1)' : 'var(--s5)'}
                      {...tipProps(tip)}
                    />
                  )}
                  <text className={s.vl} x={x + bw / 2} y={y - 6} textAnchor="middle">{g.count}</text>
                  <text className={s.ax} x={x + bw / 2} y={H - 6} textAnchor="middle">{g.label}</text>
                </g>
              );
            })}
          </svg>
        );
      }}
    </Chart>
  );
}

function GenderDept({ data }: { data: PeopleTabData }) {
  const tipProps = useTip();
  const rows = data.makeup.genderByDepartment;
  const parts = [
    ['men', 'Men', 'var(--s1)'],
    ['women', 'Women', 'var(--s3)'],
    ['nonBinary', 'Non-binary', 'var(--s6)'],
  ] as const;
  const mx = Math.max(1, ...rows.map((d) => d.total));
  return (
    <Chart label="Gender split by department">
      {(W) => {
        const lw = labelWidth(W, rows);
        const rh = 40;
        return (
          <svg className={s.c} viewBox={`0 0 ${W} ${rows.length * rh}`}>
            {rows.map((d, i) => {
              const y = i * rh + 8;
              const label = <text x={lw - 12} y={y + 10} textAnchor="end" style={LABEL_STYLE}>{d.label}</text>;
              if (d.hidden || !d.split) {
                return (
                  <g key={d.id}>
                    {label}
                    <text className={s.hid} x={lw} y={y + 10}>{TOO_FEW}</text>
                  </g>
                );
              }
              const split = d.split;
              const t = split.men + split.women + split.nonBinary;
              if (t === 0) {
                return (
                  <g key={d.id}>
                    {label}
                    <text className={s.hid} x={lw} y={y + 10}>Not recorded</text>
                  </g>
                );
              }
              let x = lw;
              return (
                <g key={d.id}>
                  {label}
                  {parts.map(([k, name, c]) => {
                    const v = split[k];
                    if (!v) return null;
                    const w = ((W - lw - 70) * v) / mx;
                    const x0 = x;
                    x += w;
                    const tip = <TipBody label={d.label} rows={[[v, name, c], [`${Math.round((v / t) * 100)}%`, `of ${t}`]]} />;
                    return <rect key={k} className={`${s.bar} ${s.growx}`} style={delay(i * 60)} x={x0} y={y} width={Math.max(0, w - 2)} height={14} rx={3} fill={c} {...tipProps(tip)} />;
                  })}
                  <text className={s.vl} x={x + 6} y={y + 11}>{Math.round((split.women / t) * 100)}% women</text>
                </g>
              );
            })}
          </svg>
        );
      }}
    </Chart>
  );
}

function TenureAge({ data }: { data: PeopleTabData }) {
  const tipProps = useTip();
  const { rows, company } = data.makeup.tenureAgeByDepartment;
  const shown = rows.filter((r) => !r.hidden).length; // the hidden rows come last
  const maxT = Math.max(0, ...rows.map((r) => r.averageTenureYears ?? 0));
  const maxA = Math.max(0, ...rows.map((r) => r.averageAgeYears ?? 0));
  const cols = [
    { title: 'Average tenure (yrs)', short: 'Tenure (yrs)', name: 'Average tenure', key: 'averageTenureYears', mx: Math.max(5, Math.ceil(maxT)), avg: company.averageTenureYears, fmt: (v: number) => v.toFixed(1), unit: ' yrs' },
    { title: 'Average age', short: 'Age', name: 'Average age', key: 'averageAgeYears', mx: Math.max(50, Math.ceil(maxA / 10) * 10), avg: company.averageAgeYears, fmt: (v: number) => String(Math.round(v)), unit: '' },
  ] as const;
  return (
    <Chart label="Average tenure and age by department, with the company average">
      {(W) => {
        const lw = labelWidth(W, rows);
        const rh = 40;
        const col = (W - lw - 24) / 2;
        return (
          <svg className={s.c} viewBox={`0 0 ${W} ${rows.length * rh + 26}`}>
            {cols.map((c, ci) => {
              const x0 = lw + ci * (col + 20);
              const w0 = col - 36;
              return (
                <g key={c.key}>
                  <text x={x0} y={12} style={{ fontSize: 11.5, fontWeight: 700, fill: 'var(--muted)' }}>{col < 130 ? c.short : c.title}</text>
                  {rows.map((r, i) => {
                    const v = r[c.key];
                    const y = i * rh + 24;
                    if (r.hidden) {
                      return ci > 0 ? null : (
                        <g key={r.id}>
                          <text x={lw - 12} y={y + 12} textAnchor="end" style={LABEL_STYLE}>{r.label}</text>
                          <text className={s.hid} x={lw} y={y + 12}>{TOO_FEW}</text>
                        </g>
                      );
                    }
                    const w = v == null ? 0 : (w0 * v) / c.mx;
                    const tip = <TipBody label={r.label} rows={[[v == null ? DASH : c.fmt(v) + c.unit, c.name, 'var(--s2)'], [c.avg == null ? DASH : c.fmt(c.avg) + c.unit, 'company average']]} />;
                    return (
                      <g key={r.id}>
                        {ci === 0 && <text x={lw - 12} y={y + 12} textAnchor="end" style={LABEL_STYLE}>{r.label}</text>}
                        <rect x={x0} y={y} width={w0} height={16} rx={4} fill="#F1F5F3" />
                        {v != null && <rect className={`${s.bar} ${s.growx}`} style={delay(i * 60)} x={x0} y={y} width={w} height={16} rx={4} fill="var(--s2)" {...tipProps(tip)} />}
                        <text className={s.vl} x={x0 + w0 + 6} y={y + 12}>{v == null ? DASH : c.fmt(v)}</text>
                      </g>
                    );
                  })}
                  {c.avg != null && shown > 0 && (
                    <line x1={x0 + (w0 * c.avg) / c.mx} x2={x0 + (w0 * c.avg) / c.mx} y1={20} y2={shown * rh + 14} stroke="var(--text)" strokeWidth={1.5} strokeDasharray="3 3" />
                  )}
                </g>
              );
            })}
          </svg>
        );
      }}
    </Chart>
  );
}

export function PeopleMakeup({ data }: { data: PeopleTabData }) {
  const m = data.makeup;
  const empty = data.kpis.headcount === 0;
  const fewer = data.assumptions.smallGroupMin;
  const ageGap = m.ageGroups.notRecorded;
  const ta = m.tenureAgeByDepartment;
  const yrs = (v: number | null) => (v == null ? DASH : `${v.toFixed(1)} yrs`);

  return (
    <>
      <div className={s.sec}><h2>Team make-up</h2><span>As of {dayMonth(data.range.until)}</span></div>
      {empty ? (
        <section className={s.card}><p className={s.empty}>No one in this view on {dayMonth(data.range.until)}.</p></section>
      ) : (
        <>
          <div className={s.g2b}>
            <ChartCard
              title="Headcount by department"
              info="Employees in each department on the last day picked, split by employment type."
              right={<Legend items={[['Full time', 'var(--s1)'], ['Probation', 'var(--s2)'], ['Intern', 'var(--s3)'], ['Notice', 'var(--s4)'], ...(m.byDepartment.some((d) => d.split.OTHER > 0) ? [['Other', MIX_COLOUR.OTHER] as [string, string]] : [])]} />}
            >
              <DeptHeadcount data={data} />
              <HiddenTable caption="Headcount by department" head={['Department', 'Total', ...MIX_ORDER.map((b) => MIX_LABEL[b])]} rows={m.byDepartment.map((d) => [d.label, d.total, ...MIX_ORDER.map((b) => d.split[b])])} />
            </ChartCard>
            <ChartCard
              title="Age groups"
              info={`Age from date of birth on the last day picked.${ageGap ? ` ${ageGap} ${ageGap === 1 ? 'employee' : 'employees'} without a date of birth ${ageGap === 1 ? 'is' : 'are'} not shown.` : ''}`}
              right={<span className={s.sub}>Average {m.ageGroups.averageYears == null ? DASH : Math.round(m.ageGroups.averageYears)}</span>}
            >
              {!m.ageGroups.groups ? <p className={s.empty}>{TOO_FEW}</p> : m.ageGroups.groups.every((g) => g.count === 0) ? <p className={s.empty}>Not recorded · no dates of birth on file.</p> : <AgeGroups data={data} />}
              <HiddenTable caption="Age groups" head={['Group', 'People']} rows={(m.ageGroups.groups ?? []).map((g) => [g.label, g.count])} />
            </ChartCard>
          </div>
          <div className={`${s.g2} ${s.mt}`}>
            <ChartCard
              title="Gender by department"
              info={`Shown only when every gender group in the department has ${fewer} or more people. A larger department can be hidden too, so a small one can't be worked out from the total.`}
              right={<Legend items={[['Men', 'var(--s1)'], ['Women', 'var(--s3)'], ['Non-binary', 'var(--s6)']]} />}
            >
              <GenderDept data={data} />
              <Includes rows={m.genderByDepartment} />
              <HiddenTable
                caption="Gender by department"
                head={['Department', 'Men', 'Women', 'Non-binary', 'Not recorded']}
                rows={m.genderByDepartment.map((d) => (d.hidden || !d.split ? [d.label, 'hidden', 'hidden', 'hidden', 'hidden'] : [d.label, d.split.men, d.split.women, d.split.nonBinary, d.split.notRecorded + d.split.preferNotToSay]))}
              />
            </ChartCard>
            <ChartCard
              title="Tenure and age by department"
              info="Average years since joining, and average age, for each department. The dashed line is the company average. Departments under 5 people are joined or hidden; a larger one can be hidden too, so a small one can't be worked out from the average."
              right={<Legend items={[['Dept', 'var(--s2)'], ['Company avg', 'var(--text)']]} />}
            >
              <TenureAge data={data} />
              <Includes rows={ta.rows} />
              <HiddenTable caption="Tenure and age by department" head={['Department', 'People', 'Tenure', 'Age']} rows={ta.rows.map((r) => r.hidden ? [r.label, r.people, 'hidden', 'hidden'] : [r.label, r.people, yrs(r.averageTenureYears), r.averageAgeYears == null ? DASH : String(Math.round(r.averageAgeYears))])} />
            </ChartCard>
          </div>
        </>
      )}
    </>
  );
}

// ── Movement ─────────────────────────────────────────────────────────────────
function JoinLeft({ data }: { data: PeopleTabData }) {
  const tipProps = useTip();
  const buckets = data.movement.buckets;
  const a = buckets.map((b) => b.joined ?? 0);
  const b = buckets.map((x) => x.left ?? 0);
  return (
    <Chart label={`Joined and left by ${data.movement.granularity}`}>
      {(W) => {
        const H = 176;
        const pl = 22;
        const mid = 84;
        const mx = Math.max(3, ...a, ...b);
        const u = (mid - 24) / mx;
        const n = Math.max(1, buckets.length);
        const gw = (W - pl) / n;
        const bw = Math.max(8, Math.min(16, gw * 0.4));
        const ticks: number[] = [];
        for (let k = -mx; k <= mx; k++) {
          if (k === 0) continue;
          if (k % (mx > 4 ? 2 : 1) || (Math.abs(k) !== mx && mx > 2)) continue;
          ticks.push(k);
        }
        return (
          <svg className={s.c} viewBox={`0 0 ${W} ${H}`}>
            {ticks.map((k) => {
              const y = mid - k * u;
              return (
                <g key={k}>
                  <line x1={pl} x2={W} y1={y} y2={y} stroke="var(--line2)" />
                  <text className={s.ax} x={pl - 6} y={y + 3.5} textAnchor="end">{Math.abs(k)}</text>
                </g>
              );
            })}
            {buckets.map((bk, i) => {
              const cx = pl + gw * i + gw / 2;
              const x = cx - bw / 2;
              const ha = a[i] * u;
              const hb = b[i] * u;
              const tip = (
                <TipBody
                  label={bk.label}
                  rows={[[bk.joined ?? DASH, 'joined', 'var(--s2)'], [bk.left ?? DASH, 'left', 'var(--s4)'], [bk.joined == null || bk.left == null ? DASH : signed(bk.joined - bk.left), 'net change']]}
                />
              );
              const tp = tipProps(tip);
              return (
                <g key={bk.key}>
                  <rect x={cx - gw / 2} y={8} width={gw} height={H - 30} fill="transparent" {...tp} />
                  {a[i] > 0 && (
                    <>
                      <path className={`${s.bar} ${s.grow} ${s['up-o']}`} style={delay(i * 25)} d={`M${x},${mid - 1}V${mid - 1 - ha + 4}q0-4 4-4h${bw - 8}q4 0 4 4V${mid - 1}z`} fill="var(--s2)" {...tp} />
                      <text className={s.vl} x={cx} y={mid - ha - 6} textAnchor="middle">{a[i]}</text>
                    </>
                  )}
                  {b[i] > 0 && (
                    <>
                      <path className={`${s.bar} ${s.grow} ${s['dn-o']}`} style={delay(i * 25)} d={`M${x},${mid + 1}V${mid + 1 + hb - 4}q0 4 4 4h${bw - 8}q4 0 4-4V${mid + 1}z`} fill="var(--s4)" {...tp} />
                      <text className={s.vl} x={cx} y={mid + hb + 14} textAnchor="middle">{b[i]}</text>
                    </>
                  )}
                  <text className={s.ax} x={cx} y={H - 4} textAnchor="middle">{bk.label}</text>
                </g>
              );
            })}
            <line x1={pl} x2={W} y1={mid} y2={mid} stroke="#C4CAD0" />
          </svg>
        );
      }}
    </Chart>
  );
}

function DeptJoinLeft({ data }: { data: PeopleTabData }) {
  const tipProps = useTip();
  const rows = data.movement.byDepartment;
  return (
    <Chart label="Joined and left by department">
      {(W) => {
        const lw = lwf(W);
        const rh = 40;
        const mid = lw + (W - lw) / 2;
        const mx = Math.max(3, ...rows.map((r) => r.joined), ...rows.map((r) => r.left));
        const u = ((W - lw) / 2 - 30) / mx;
        return (
          <svg className={s.c} viewBox={`0 0 ${W} ${rows.length * rh + 4}`}>
            {rows.map((r, i) => {
              const y = i * rh + 8;
              const tp = tipProps(<TipBody label={r.label} rows={[[r.joined, 'joined', 'var(--s2)'], [r.left, 'left', 'var(--s4)'], [signed(r.joined - r.left), 'net change']]} />);
              return (
                <g key={r.id}>
                  <text x={lw - 12} y={y + 14} textAnchor="end" style={LABEL_STYLE}>{r.label}</text>
                  <rect x={lw} y={y - 4} width={W - lw} height={28} fill="transparent" {...tp} />
                  {r.left ? (
                    <>
                      <rect className={`${s.bar} ${s.growx} ${s.fromRight}`} style={delay(i * 60)} x={mid - 1 - r.left * u} y={y} width={r.left * u} height={20} rx={4} fill="var(--s4)" {...tp} />
                      <text className={s.vl} x={mid - r.left * u - 8} y={y + 14} textAnchor="end">{r.left}</text>
                    </>
                  ) : (
                    <text className={s.ax} x={mid - 8} y={y + 14} textAnchor="end">0</text>
                  )}
                  {r.joined ? (
                    <>
                      <rect className={`${s.bar} ${s.growx}`} style={delay(i * 60)} x={mid + 1} y={y} width={r.joined * u} height={20} rx={4} fill="var(--s2)" {...tp} />
                      <text className={s.vl} x={mid + r.joined * u + 8} y={y + 14}>{r.joined}</text>
                    </>
                  ) : (
                    <text className={s.ax} x={mid + 8} y={y + 14}>0</text>
                  )}
                </g>
              );
            })}
            <line x1={mid} x2={mid} y1={2} y2={rows.length * rh} stroke="#9AA39E" />
          </svg>
        );
      }}
    </Chart>
  );
}

function Heatmap({ data }: { data: PeopleTabData }) {
  const tipProps = useTip();
  const { years } = data.movement.heatmap;
  const { fromMonth, toMonth } = data.range;
  const heads = Array.from({ length: 12 }, (_, i) => MONTHS[(data.range.fyStartMonth - 1 + i) % 12]);
  const joined = new Map(data.movement.granularity === 'month' ? data.movement.buckets.map((b) => [b.key, b.joined] as const) : []);
  const all = years.flatMap((y) => y.months).filter((m): m is { month: string; left: number } => m.left != null);
  const top = Math.max(0, ...all.map((m) => m.left));
  const highest = top > 0 ? all.filter((m) => m.left === top).map((m) => monthLabel(m.month)) : [];

  return (
    <>
      <div className={s.hm} role="table" aria-label="Leavers by month and financial year">
        <div role="row" style={{ display: 'contents' }}>
          <div role="columnheader" />
          {heads.map((h) => <div key={h} role="columnheader" className={s.hh}>{h}</div>)}
          <div role="columnheader" className={s.hh} style={{ textAlign: 'right' }}>Year</div>
        </div>
        {years.map((y) => {
          const recorded = y.months.filter((m) => m.left != null).length;
          return (
            <div key={y.label} role="row" style={{ display: 'contents' }}>
              <div role="rowheader" className={s.rl}>{y.label}</div>
              {y.months.map((m) => {
                if (m.left == null) return <div key={m.month} role="cell" className={`${s.cell} ${s.fu}`} aria-label={`${monthLabel(m.month)}: not yet`} />;
                const v = m.left;
                const picked = m.month >= fromMonth && m.month <= toMonth;
                const j = joined.get(m.month);
                const tip = <TipBody label={monthLabel(m.month)} rows={[[v, 'left'], ...(j != null ? [[j, 'joined'] as [number, string]] : [])]} />;
                return (
                  <div
                    key={m.month}
                    role="cell"
                    className={`${s.cell} ${picked ? s.pk : ''}`}
                    style={{ background: SHADES[Math.min(v, 4)], color: v >= 2 ? '#fff' : 'var(--text)' }}
                    aria-label={`${monthLabel(m.month)}: ${v} left`}
                    {...tipProps(tip)}
                  >
                    {v || ''}
                  </div>
                );
              })}
              <div role="cell" className={s.yt}>
                {y.left} left
                <small>{y.attrition == null ? DASH : `${Math.round(y.attrition * 100)}%`} attrition{recorded < 12 ? ` · ${recorded} mo` : ''}</small>
              </div>
            </div>
          );
        })}
      </div>
      <div className={s.scale}>
        Fewer {SHADES.slice(0, 4).map((c) => <i key={c} style={{ background: c }} />)} More
        {highest.length > 0 && <> &nbsp;·&nbsp; Highest {highest.length === 1 ? 'month' : 'months'}: {highest.join(', ')} ({top} left{highest.length > 1 ? ' each' : ''})</>}
      </div>
    </>
  );
}

export function PeopleMovement({ data }: { data: PeopleTabData }) {
  const mv = data.movement;
  return (
    <>
      <div className={s.sec}><h2>Movement</h2><span>{rangeLabel(data.range.fromMonth, data.range.toMonth)}</span></div>
      <div className={s.g2}>
        <ChartCard
          title={`Joined and left by ${mv.granularity}`}
          info="Joined above the line, left below it. Over 15 months it switches to quarters."
          right={<Legend items={[['Joined', 'var(--s2)'], ['Left', 'var(--s4)']]} />}
        >
          <JoinLeft data={data} />
          <HiddenTable caption="Joined and left" head={['Period', 'Joined', 'Left']} rows={mv.buckets.map((b) => [b.label, b.joined ?? DASH, b.left ?? DASH])} />
        </ChartCard>
        <ChartCard
          title="Joined and left by department"
          info="People who joined (right) and left (left) each department in the selected dates."
          right={<Legend items={[['Left', 'var(--s4)'], ['Joined', 'var(--s2)']]} />}
        >
          {mv.byDepartment.length === 0 ? <p className={s.empty}>No one joined or left in these dates.</p> : <DeptJoinLeft data={data} />}
          <HiddenTable caption="Joined and left by department" head={['Department', 'Joined', 'Left']} rows={mv.byDepartment.map((d) => [d.label, d.joined, d.left])} />
        </ChartCard>
      </div>
      <ChartCard
        className={s.mt}
        title="When people leave"
        info="Each box is the number of people who left that month. Darker = more. Always shows every year so the high months stand out."
        right={<span className={s.sub}>Selected dates are outlined</span>}
      >
        <div className={s.tw}>
          <Heatmap data={data} />
        </div>
      </ChartCard>
    </>
  );
}
