'use client';

// Team make-up and Movement (recharts). Rows are counted on the server; the
// browser only draws them. Each chart has a hidden table as its text alternative.
import { Bar, BarChart, CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import s from './people.module.css';
import type { PeopleTabData } from './people-types';
import { dayMonth } from './people-range';
import { GENDER_COLOUR, GENDER_LABEL, GENDER_ORDER, HEAT_SHADES, MIX_COLOUR, MIX_LABEL, MIX_ORDER, heatLevel, pct, years } from './people-format';

const AXIS = { fontSize: 12, fill: '#3E4541' };
const GRID = '#E4EAE6';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const legendText = (v: string) => <span style={{ color: '#3E4541' }}>{v}</span>;
const rowHeight = (n: number) => Math.max(180, n * 34 + 60);

function HiddenTable({ caption, head, rows }: { caption: string; head: string[]; rows: Array<Array<string | number>> }) {
  return (
    <table className={s.srOnly}>
      <caption>{caption}</caption>
      <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
    </table>
  );
}

function Box({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className={s.chartBox}>
      <div>
        <h3 className={s.h3}>{title}</h3>
        {sub && <p className={s.sub}>{sub}</p>}
      </div>
      {children}
    </div>
  );
}

export function PeopleMakeup({ data }: { data: PeopleTabData }) {
  const m = data.makeup;
  const types = MIX_ORDER.filter((b) => m.byDepartment.some((d) => d.split[b] > 0));
  const deptRows = m.byDepartment.map((d) => ({ label: d.label, ...d.split }));
  const genderRows = m.genderByDepartment.filter((d) => !d.hidden && d.split).map((d) => ({ label: d.label, ...d.split! }));
  const hiddenDepts = m.genderByDepartment.filter((d) => d.hidden);
  const genders = GENDER_ORDER.filter((g) => genderRows.some((r) => (r as any)[g] > 0));
  const ta = m.tenureAgeByDepartment;
  const taRows = ta.rows.map((r) => ({ label: r.label, tenure: r.averageTenureYears, age: r.averageAgeYears }));
  const empty = data.kpis.headcount === 0;

  return (
    <section className={s.card} aria-labelledby="hr-makeup">
      <div className={s.cardHead}><h2 id="hr-makeup" className={s.h2}>Team make-up</h2><span className={s.sub}>On {dayMonth(data.range.until)}</span></div>
      {empty ? <p className={s.empty}>No one in this view on {dayMonth(data.range.until)}.</p> : (
        <div className={s.grid2}>
          <Box title="Headcount by department" sub="Split by employment type">
            <div aria-label="Headcount by department, split by employment type" role="img" style={{ height: rowHeight(deptRows.length) }}>
              <ResponsiveContainer>
                <BarChart data={deptRows} layout="vertical" margin={{ left: 8, right: 16 }}>
                  <CartesianGrid horizontal={false} stroke={GRID} />
                  <XAxis type="number" allowDecimals={false} tick={AXIS} />
                  <YAxis type="category" dataKey="label" width={110} tick={AXIS} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
                  {types.map((b) => <Bar key={b} dataKey={b} name={MIX_LABEL[b]} stackId="a" fill={MIX_COLOUR[b]} isAnimationActive={false} />)}
                </BarChart>
              </ResponsiveContainer>
            </div>
            <HiddenTable caption="Headcount by department" head={['Department', 'Total', ...types.map((b) => MIX_LABEL[b])]} rows={m.byDepartment.map((d) => [d.label, d.total, ...types.map((b) => d.split[b])])} />
          </Box>

          <Box title="Age groups" sub={`Average ${years(m.ageGroups.averageYears)}`}>
            {m.ageGroups.groups.every((g) => g.count === 0) ? <p className={s.empty}>No dates of birth recorded.</p> : (
            <div aria-label="People by age group" role="img" style={{ height: 220 }}>
                <ResponsiveContainer>
                  <BarChart data={m.ageGroups.groups} margin={{ right: 8 }}>
                    <CartesianGrid vertical={false} stroke={GRID} />
                    <XAxis dataKey="label" tick={AXIS} />
                    <YAxis allowDecimals={false} tick={AXIS} width={32} />
                    <Tooltip />
                    <Bar dataKey="count" name="People" fill="#0F8A63" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
            {m.ageGroups.notRecorded > 0 && <p className={s.sub}>{m.ageGroups.notRecorded} {m.ageGroups.notRecorded === 1 ? 'employee' : 'employees'} without a date of birth {m.ageGroups.notRecorded === 1 ? 'is' : 'are'} not shown.</p>}
            <HiddenTable caption="Age groups" head={['Group', 'People']} rows={m.ageGroups.groups.map((g) => [g.label, g.count])} />
          </Box>

          <Box title="Gender by department" sub={`Departments with fewer than ${data.assumptions.smallGroupMin} people are hidden`}>
            {genderRows.length === 0 ? <p className={s.empty}>Hidden · fewer than {data.assumptions.smallGroupMin} people in each department</p> : (
              <div aria-label="Gender split by department" role="img" style={{ height: rowHeight(genderRows.length) }}>
                <ResponsiveContainer>
                  <BarChart data={genderRows} layout="vertical" margin={{ left: 8, right: 16 }}>
                    <CartesianGrid horizontal={false} stroke={GRID} />
                    <XAxis type="number" allowDecimals={false} tick={AXIS} />
                    <YAxis type="category" dataKey="label" width={110} tick={AXIS} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
                    {genders.map((g) => <Bar key={g} dataKey={g} name={GENDER_LABEL[g]} stackId="g" fill={GENDER_COLOUR[g]} isAnimationActive={false} />)}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
            {hiddenDepts.length > 0 && <p className={s.sub}>{hiddenDepts.map((d) => d.label).join(', ')}: hidden · fewer than {data.assumptions.smallGroupMin} people</p>}
            <HiddenTable caption="Gender by department" head={['Department', ...GENDER_ORDER.map((g) => GENDER_LABEL[g])]} rows={m.genderByDepartment.map((d) => [d.label, ...GENDER_ORDER.map((g) => (d.hidden || !d.split ? 'hidden' : d.split[g]))])} />
          </Box>

          <Box title="Tenure and age by department" sub={`Dashed line: company average (tenure ${years(ta.company.averageTenureYears)}, age ${years(ta.company.averageAgeYears)})`}>
            <div aria-label="Average tenure and age by department" role="img" style={{ height: rowHeight(taRows.length) }}>
              <ResponsiveContainer>
                <BarChart data={taRows} layout="vertical" margin={{ left: 8, right: 16 }}>
                  <CartesianGrid horizontal={false} stroke={GRID} />
                  <XAxis type="number" tick={AXIS} />
                  <YAxis type="category" dataKey="label" width={110} tick={AXIS} />
                  <Tooltip formatter={(v: number) => years(v)} />
                  <Legend wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
                  <Bar dataKey="tenure" name="Tenure (yrs)" fill="#054A37" isAnimationActive={false} />
                  <Bar dataKey="age" name="Age (yrs)" fill="#57C39B" isAnimationActive={false} />
                  {ta.company.averageTenureYears != null && <ReferenceLine x={ta.company.averageTenureYears} stroke="#054A37" strokeDasharray="4 4" />}
                  {ta.company.averageAgeYears != null && <ReferenceLine x={ta.company.averageAgeYears} stroke="#3FB58C" strokeDasharray="4 4" />}
                </BarChart>
              </ResponsiveContainer>
            </div>
            <HiddenTable caption="Tenure and age by department" head={['Department', 'People', 'Tenure', 'Age']} rows={ta.rows.map((r) => [r.label, r.people, years(r.averageTenureYears), years(r.averageAgeYears)])} />
          </Box>
        </div>
      )}
    </section>
  );
}

export function PeopleMovement({ data }: { data: PeopleTabData }) {
  const mv = data.movement;
  // Joined above the line, left below it.
  const flow = mv.buckets.map((b) => ({ label: b.label, joined: b.joined, left: b.left == null ? null : -b.left }));
  const byDept = mv.byDepartment.map((d) => ({ label: d.label, joined: d.joined, left: -d.left }));
  const max = Math.max(0, ...mv.heatmap.years.flatMap((y) => y.months.map((m) => m.left ?? 0)));
  const from = data.range.fromMonth;
  const to = data.range.toMonth;
  const fyMonths = Array.from({ length: 12 }, (_, i) => MONTHS[(data.range.fyStartMonth - 1 + i) % 12]);
  const abs = (v: number) => Math.abs(v);

  return (
    <section className={s.card} aria-labelledby="hr-movement">
      <div className={s.cardHead}><h2 id="hr-movement" className={s.h2}>Movement</h2><span className={s.sub}>Joined and left in the dates picked</span></div>
      <div className={s.grid2}>
        <Box title={`Joined and left by ${mv.granularity}`} sub="Joined above the line, left below">
          <div aria-label={`Joined and left by ${mv.granularity}`} role="img" style={{ height: 240 }}>
            <ResponsiveContainer>
              <BarChart data={flow} stackOffset="sign" margin={{ right: 8 }}>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis dataKey="label" tick={AXIS} interval="preserveStartEnd" minTickGap={8} />
                <YAxis allowDecimals={false} tick={AXIS} width={32} tickFormatter={(v: number) => String(Math.abs(v))} />
                <Tooltip formatter={(v: number) => abs(v)} />
                <ReferenceLine y={0} stroke="#3E4541" />
                <Bar dataKey="joined" name="Joined" stackId="m" fill="#0F8A63" isAnimationActive={false} />
                <Bar dataKey="left" name="Left" stackId="m" fill="#3A3F3C" isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <HiddenTable caption="Joined and left" head={['Period', 'Joined', 'Left']} rows={mv.buckets.map((b) => [b.label, b.joined ?? '—', b.left ?? '—'])} />
        </Box>

        <Box title="Joined and left by department" sub="Joined to the right, left to the left">
          {byDept.length === 0 ? <p className={s.empty}>No one joined or left in these dates.</p> : (
            <div aria-label="Joined and left by department" role="img" style={{ height: rowHeight(byDept.length) }}>
              <ResponsiveContainer>
                <BarChart data={byDept} layout="vertical" stackOffset="sign" margin={{ left: 8, right: 16 }}>
                  <CartesianGrid horizontal={false} stroke={GRID} />
                  <XAxis type="number" allowDecimals={false} tick={AXIS} tickFormatter={(v: number) => String(Math.abs(v))} />
                  <YAxis type="category" dataKey="label" width={110} tick={AXIS} />
                  <Tooltip formatter={(v: number) => abs(v)} />
                  <ReferenceLine x={0} stroke="#3E4541" />
                  <Bar dataKey="joined" name="Joined" stackId="d" fill="#0F8A63" isAnimationActive={false} />
                  <Bar dataKey="left" name="Left" stackId="d" fill="#3A3F3C" isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          <HiddenTable caption="Joined and left by department" head={['Department', 'Joined', 'Left']} rows={mv.byDepartment.map((d) => [d.label, d.joined, d.left])} />
        </Box>
      </div>

      <div style={{ marginTop: 20 }}>
        <h3 className={s.h3}>Leavers by month</h3>
        <p className={s.sub}>Each financial year; the dates picked are outlined.</p>
        <div className={s.tableWrap} style={{ marginTop: 8 }}>
          <div className={s.heat} role="table" aria-label="Leavers by month and financial year">
            <div role="row" style={{ display: 'contents' }}>
              <span role="columnheader" />
              {fyMonths.map((m) => <span key={m} role="columnheader" className={s.heatHead}>{m}</span>)}
              <span role="columnheader" className={`${s.heatHead} ${s.heatHeadTotal}`}>Year</span>
            </div>
            {mv.heatmap.years.map((y) => (
              <div key={y.label} role="row" style={{ display: 'contents' }}>
                <span role="rowheader" className={s.heatYear}>{y.label}</span>
                {y.months.map((m) => {
                  const lvl = heatLevel(m.left, max);
                  const picked = m.month >= from && m.month <= to;
                  return (
                    <span
                      key={m.month}
                      role="cell"
                      className={`${s.heatCell} ${picked ? s.heatSelected : ''}`}
                      style={{ background: lvl < 0 ? 'transparent' : HEAT_SHADES[lvl], color: lvl >= 3 ? '#fff' : '#3E4541' }}
                      title={`${m.month}: ${m.left ?? '—'} left`}
                    >
                      {m.left == null ? '' : m.left}
                    </span>
                  );
                })}
                <span role="cell" className={s.heatTotal}>{y.left} left, {pct(y.attrition, 1)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
