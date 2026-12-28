'use client';

import { useRouter } from 'next/navigation';
// Asset analytics, in the design's sections and chart shapes: Next 30 days,
// Inventory, Allocation, Asset health, Configuration, Lifecycle, Money and
// Records. Rows are counted on the server; the browser only draws them. Health
// by company, repairs by problem and the configuration explorer live in
// assets-health.tsx; "Right laptop for the job" is hidden (owner, 9 Dec 2026).
// Clicking a type filters the page; "View in register" opens the register.
import { useState, type ReactNode } from 'react';
import { openNewAssetForms } from '@/app/(dashboard)/(operations)/assets/new-asset-forms';
import type { AssetsTabData } from './assets-types';
import { Chart } from '../people/people-charts';
import { TOO_FEW } from '../people/people-format';
import { rangeLabel } from '../people/people-range';
import { TipBody, useTip } from '../people/people-ui';
import { Card, Cols, DASH, Empty, HBars, Lg, AMBER, cx, inrShort } from './assets-ui';
import { CompanyHealthCards, ConfigurationExplorerCard, RepairsByProblemCard, holderStats } from './assets-health';

/** Items that left the company (not damage). */
const LEFT = '#E07A7E';
const AGE_COLORS = ['#BFE6D3', 'var(--s3)', 'var(--s2)', 'var(--s1)', '#0B2E22', '#C9D3CE'];
const AGE_NAMES = ['Under 1 y', '1–2 y', '2–3 y', '3–4 y', '4+ y', 'Unknown'];
const BOX = ['#054A37', '#0F8A63', '#57C39B', '#8FD3B6', '#3A3F3C', '#7A8580', '#B9C4BF'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pct = (v: number, n: number) => (n ? `${((v / n) * 100).toFixed(1)}%` : DASH);

function Sec({ title, right }: { title: string; right: ReactNode }) {
  return <div className={cx('sec')}><h2>{title}</h2><span>{right}</span></div>;
}
const Sub = ({ children }: { children: ReactNode }) => <span className={cx('sub')}>{children}</span>;
const nothing = (h = 150) => <Empty text="No data for these filters" h={h} />;

/** What "Next 30 days" plots, in legend order: [key in days, legend label, colour]. */
export const NEXT30_SERIES = [
  ['returns', 'Returns due', 'var(--s4)'],
  ['joiners', 'Joiners need kit', 'var(--s2)'],
  ['warranties', 'Warranties ending', 'var(--s3)'],
  ['renewals', 'Rent renewals', '#A9B4AF'],
  ['repairs', 'Back from repair', 'var(--s5)'],
] as const;
type Next30Key = (typeof NEXT30_SERIES)[number][0];

/** The people a Next 30 days form goes to: joiners holding nothing (assign), holders with items due back (handover). Unmatched holders cannot get a form. */
export function next30People(data: AssetsTabData) {
  const joiners = data.next30.joiners.filter((j) => j.items === 0).map((j) => ({ id: j.id, name: j.name }));
  const seen = new Map<string, string>();
  for (const r of data.next30.returns ?? []) if (r.person.id && !seen.has(r.person.id)) seen.set(r.person.id, r.person.name);
  const returners = [...seen.entries()].map(([id, name]) => ({ id, name }));
  const unmatched = (data.next30.returns ?? []).filter((r) => !r.person.id).length;
  return { joiners, returners, unmatched };
}

/** The design's "Next 30 days" strip, one stacked column per day from today to today + 30. */
function Next30({ data }: { data: AssetsTabData }) {
  const tipProps = useTip();
  const days = data.next30.days ?? [];
  if (!days.some((d) => NEXT30_SERIES.some(([k]) => d[k as Next30Key]))) return <Empty text={days.length ? 'Nothing falls due in the next 30 days' : 'Not available from the server yet'} h={54} />;
  const label = (iso: string) => `${iso.slice(8, 10)} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
  const mx = Math.max(1, ...days.map((d) => NEXT30_SERIES.reduce((s, [k]) => s + d[k as Next30Key], 0)));
  return (
    <Chart label="Next 30 days">
      {(W0) => {
        const W = Math.max(300, Math.round(W0 || 500)), pl = 10, pr = 10, H = 74, base = 52, top = 6;
        const slot = (W - pl - pr) / days.length;
        const bw = Math.max(3, Math.min(14, slot - 3));
        return (
          <svg className={cx('c')} viewBox={`0 0 ${W} ${H}`}>
            <line x1={pl} x2={W - pr} y1={base} y2={base} stroke="var(--line)" strokeWidth={1} />
            {[0, 7, 14, 21, 28].filter((i) => days[i]).map((i) => <text key={i} className={cx('ax')} x={pl + slot * i + slot / 2} y={H - 6} textAnchor={i ? 'middle' : 'start'}>{i ? label(days[i].day) : 'Today'}</text>)}
            {days.map((d, i) => {
              let y = base;
              const parts = NEXT30_SERIES.filter(([k]) => d[k as Next30Key]);
              if (!parts.length) return null;
              return (
                <g key={d.day} data-day={d.day} {...tipProps(<TipBody label={label(d.day)} rows={parts.map(([k, name]) => [String(d[k as Next30Key]), name] as [string, string])} />)}>
                  {parts.map(([k, , color]) => {
                    const h = (d[k as Next30Key] / mx) * (base - top);
                    y -= h;
                    return <rect key={k} x={pl + slot * i + (slot - bw) / 2} y={y} width={bw} height={Math.max(2, h)} rx={2} fill={color} />;
                  })}
                </g>
              );
            })}
          </svg>
        );
      }}
    </Chart>
  );
}

/** The design's treemap (box size = count), one box per type. */
function TypeBoxes({ rows, onPick }: { rows: Array<{ key: string; name: string; v: number }>; onPick: (key: string) => void }) {
  const tipProps = useTip();
  type Box = { key: string; name: string; v: number; c: string; x: number; y: number; w: number; h: number };
  const split = (arr: Array<Omit<Box, 'x' | 'y' | 'w' | 'h'>>, x: number, y: number, w: number, h: number, out: Box[]) => {
    if (!arr.length) return;
    if (arr.length === 1) { out.push({ ...arr[0], x, y, w, h }); return; }
    const tot = arr.reduce((s, a) => s + a.v, 0);
    let acc = 0, k = 0;
    while (k < arr.length - 1 && acc + arr[k].v < tot / 2) { acc += arr[k].v; k++; }
    if (k === 0) { acc = arr[0].v; k = 1; }
    const f = acc / tot;
    if (w >= h) { split(arr.slice(0, k), x, y, w * f, h, out); split(arr.slice(k), x + w * f, y, w * (1 - f), h, out); }
    else { split(arr.slice(0, k), x, y, w, h * f, out); split(arr.slice(k), x, y + h * f, w, h * (1 - f), out); }
  };
  return (
    <Chart label="Assets by type, box size = count">
      {(W0) => {
        const W = Math.max(300, Math.round(W0 || 500)), H = 280;
        const out: Box[] = [];
        split([...rows].filter((r) => r.v).sort((a, b) => b.v - a.v).map((r, i) => ({ ...r, c: BOX[i % BOX.length] })), 0, 0, W, H, out);
        return (
          <svg className={cx('c')} viewBox={`0 0 ${W} ${H}`}>
            {out.map((b) => {
              // One label per box (owner, 10 Dec 2026): name and count once, inside the box. A box too
              // small for its whole name shows only the count; the name is in the hover tip.
              const light = /57C3|8FD3|B9C4/.test(b.c);
              const ink = light ? '#06301F' : '#fff';
              const bx = b.x + 2, by = b.y + 2, bw = Math.max(0, b.w - 4), bh = Math.max(0, b.h - 4);
              const room = bw - 24;
              const nameSize = [14, 13, 12, 11].find((size) => b.name.length * size * (b.name === b.name.toUpperCase() ? 0.72 : 0.6) <= room);
              return (
                <g key={b.key}>
                  <rect className={cx('tmc', 'flt')} x={bx} y={by} width={bw} height={bh} rx={8} fill={b.c} onClick={() => onPick(b.key)} {...tipProps(<TipBody label={b.name} rows={[[String(b.v), 'items']]} />)} />
                  {nameSize && bh >= 44 ? (
                    <>
                      <text x={bx + 12} y={by + 10 + nameSize} style={{ fontSize: nameSize, fontWeight: 600, fill: ink, pointerEvents: 'none' }}>{b.name}</text>
                      <text x={bx + 12} y={by + 10 + nameSize + (bh >= 60 ? 24 : 19)} style={{ fontSize: bh >= 60 ? 20 : 16, fontWeight: 700, fill: ink, pointerEvents: 'none' }}>{b.v}</text>
                    </>
                  ) : bw >= 24 && bh >= 24 ? <text x={bx + bw / 2} y={by + bh / 2 + 6} textAnchor="middle" style={{ fontSize: 16, fontWeight: 700, fill: ink, pointerEvents: 'none' }}>{b.v}</text> : null}
                </g>
              );
            })}
          </svg>
        );
      }}
    </Chart>
  );
}

/** `onSent`: a form went out (the tab shows the toast and reloads). */
export function AssetsAnalytics({ data, onType, onAttention, onDepartment, onSent }: { data: AssetsTabData; onType: (typeId: string) => void; onAttention: () => void; onDepartment: (id: string) => void; onSent?: (message: string) => void }) {
  const [perPerson, setPerPerson] = useState(false);
  const router = useRouter();
  const due = next30People(data);
  const n30 = data.next30;
  const count = (xs: unknown[] | undefined) => (xs ? xs.length : null);
  const legend: Record<Next30Key, number | null> = {
    returns: count(n30.returns),
    joiners: due.joiners.length,
    warranties: count(n30.warranties),
    renewals: count(n30.renewals),
    repairs: count(n30.backFromRepair),
  };
  const joinerWhy = due.joiners.length ? undefined : 'No joiner without kit starts in the next 30 days';
  const returnWhy = due.returners.length ? undefined : due.unmatched ? 'The holders with items due back are not matched to Apex people' : 'No returns due in the next 30 days';
  const rng = rangeLabel(data.range.fromMonth, data.range.toMonth);
  const k = data.kpis;
  const L = data.lifecycle;
  const M = data.money;
  const n = k.total;
  const T = data.byType;
  const att = T.filter((t) => t.inRepair || t.withLeavers || t.damaged || t.missing);
  // Damaged and missing counts from the server; "—" when the response has none (never 0 for "not known").
  const dmg = k.needsAttention.damaged ?? null;
  const mis = k.needsAttention.missing ?? null;
  const anyRepairs = data.repairsByMonth.some((m) => m.count);
  const anyMoves = L.movesByMonth.some((m) => m.given || m.returned);
  const anyRent = M.rentByMonth.some((m) => m.amount);
  const lastMonth = data.range.toMonth;
  const prov = (m: string) => m === data.range.today.slice(0, 7) && m === lastMonth;
  const rentAll = M.rentVsBuy.rented.rentYear;

  return (
    <div>
      <Card
        className={cx('mt', 'up30c')}
        title="Next 30 days"
        right={(
          <div className={cx('upk')}>
            {NEXT30_SERIES.map(([k, name, color]) => <span key={k} className={cx('uk')}><i style={{ background: color }} /><b>{legend[k] ?? DASH}</b>{name}</span>)}
            <button type="button" className={cx('afb', !!joinerWhy && 'locked')} disabled={!!joinerWhy} title={joinerWhy ?? 'Send an assign form to each joiner who needs kit'} aria-label={joinerWhy ? `Joiner forms (${joinerWhy})` : 'Joiner forms'}
              onClick={() => openNewAssetForms(router, { backLabel: 'Assets', prefill: { purposes: ['ASSIGN'], people: due.joiners, note: 'Joiners starting in the next 30 days who hold nothing yet.' } })}>Joiner forms</button>
            <button type="button" className={cx('afb', !!returnWhy && 'locked')} disabled={!!returnWhy} title={returnWhy ?? 'Send a handover form to each person with items due back'} aria-label={returnWhy ? `Return form (${returnWhy})` : 'Return form'}
              onClick={() => openNewAssetForms(router, { backLabel: 'Assets', prefill: { purposes: ['HANDOVER'], people: due.returners, note: `People with items due back in the next 30 days.${due.unmatched ? ` ${due.unmatched} item${due.unmatched === 1 ? ' is' : 's are'} held by someone not matched to Apex and cannot get a form.` : ''}` } })}>Return form</button>
          </div>
        )}
      >
        <div className={cx('bd2')} style={{ paddingTop: 4, paddingBottom: 6 }}><Next30 data={data} /></div>
      </Card>

      <Sec title="Inventory" right="what we own · tap any type to filter the page" />
      <div className={cx('g2')}>
        <Card title="Assets by type" right={<Sub>Box size = count</Sub>}>
          {T.length ? <TypeBoxes rows={T.map((t) => ({ key: t.id, name: t.label, v: t.total }))} onPick={onType} /> : nothing(260)}
        </Card>
        <Card title="Condition by type" right={<Lg items={[['Working', 'var(--s2)'], ['Spare', 'var(--s5)'], ['In repair', 'var(--s3)'], ['Damaged', AMBER.damaged], ['Missing', AMBER.missing], ['With leavers', 'var(--s4)']]} />}>
          {T.length ? (
            <HBars
              label="Condition by type"
              right
              onPick={onType}
              colors={['var(--s2)', 'var(--s5)', 'var(--s3)', AMBER.damaged, AMBER.missing, 'var(--s4)']}
              names={['Working', 'Spare', 'In repair', 'Damaged', 'Missing', 'With leavers']}
              rows={T.map((t) => ({ key: t.id, name: t.label, parts: [t.inUse, t.spare + t.reserved, t.inRepair, 0, 0, t.withLeavers], right: `· ${Math.round(n ? (t.total / n) * 100 : 0)}%` }))}
            />
          ) : nothing()}
        </Card>
      </div>
      <div className={cx('meta2')} style={{ margin: '6px 4px 0' }}>
        <b>{k.inUse}</b> working · <b>{k.spare}</b> spare · <b>{k.needsAttention.inRepair}</b> in repair · <b>{dmg ?? DASH}</b> damaged · <b>{mis ?? DASH}</b> missing · <b>{k.needsAttention.withLeavers}</b> with leavers · <b>{n}</b> items · tap a type or box to filter
      </div>

      <Sec title="Allocation" right="who and which department uses what" />
      <div className={cx('g2')}>
        <Card title="Assets by department" right={<div className={cx('tg')}><button type="button" className={cx(!perPerson && 'on')} aria-pressed={!perPerson} onClick={() => setPerPerson(false)}>Total</button><button type="button" className={cx(perPerson && 'on')} aria-pressed={perPerson} onClick={() => setPerPerson(true)}>Per person</button></div>}>
          <Lg items={[['In use', 'var(--s2)'], ['In repair', 'var(--s3)'], ['With leavers', 'var(--s4)']]} style={{ margin: '10px 16px 0' }} />
          {data.byDepartment.length ? (
            <HBars
              label="Assets by department"
              right
              onPick={(id) => id !== 'unmatched' && onDepartment(id)}
              colors={['var(--s2)', 'var(--s3)', 'var(--s4)']}
              names={['In use', 'In repair', 'With leavers']}
              fmt={perPerson ? (v) => v.toFixed(1) : String}
              rows={data.byDepartment.map((d) => {
                if (d.inRepair == null || d.withLeavers == null) return { key: d.id, name: d.label, parts: [], note: perPerson ? TOO_FEW : `${d.items} items · ${TOO_FEW}` };
                const div = perPerson ? Math.max(1, d.people) : 1;
                return { key: d.id, name: d.label, parts: [(d.items - d.inRepair - d.withLeavers) / div, d.inRepair / div, d.withLeavers / div], right: `· ${d.people} people` };
              })}
            />
          ) : nothing()}
        </Card>
        <Card title="Condition by department" right={<Lg items={[['Working', 'var(--s2)'], ['In repair', 'var(--s3)'], ['Damaged', AMBER.damaged], ['Missing', AMBER.missing], ['With leavers', 'var(--s4)']]} />}>
          {data.byDepartment.length ? (
            <HBars
              label="Condition by department"
              tot={false}
              colors={['var(--s2)', 'var(--s3)', AMBER.damaged, AMBER.missing, 'var(--s4)']}
              names={['Working', 'In repair', 'Damaged', 'Missing', 'With leavers']}
              fmt={(v) => `${Math.round(v)}%`}
              rows={data.byDepartment.filter((d) => d.items).map((d) => (d.inRepair == null || d.withLeavers == null
                ? { key: d.id, name: d.label, parts: [], note: TOO_FEW }
                : { key: d.id, name: d.label, parts: [((d.items - d.inRepair - d.withLeavers) / d.items) * 100, (d.inRepair / d.items) * 100, 0, 0, (d.withLeavers / d.items) * 100] }))}
            />
          ) : nothing()}
        </Card>
      </div>
      <div className={cx('g2', 'mt')}>
        <Card title="Asset allocation by employee" right={<Sub>Top {data.topHolders.length}</Sub>}>
          <div className={cx('bd2')}>
            <div className={cx('hsum')}>
              <div className={cx('hs')}><b>{data.topHolders.length ? data.topHolders[0].items : DASH}</b><span>most items one person holds</span></div>
              <div className={cx('hs')}><b>{data.topHolders.filter((h) => h.items >= 6).length}</b><span>hold 6 or more (top list)</span></div>
              {holderStats(data.health).map((s) => <div key={s.label} className={cx('hs')} title={s.why ?? undefined}><b>{s.value}</b><span>{s.label}{s.why ? <small> · {s.why}</small> : null}</span></div>)}
              <div className={cx('hs', k.needsAttention.withLeavers && 'r')}><b>{k.needsAttention.withLeavers}</b><span>items still with leavers</span></div>
            </div>
            {data.topHolders.length ? data.topHolders.map((h) => (
              <div key={h.person.id ?? h.person.name} className={cx('hpr')}>
                <span>{h.person.name}</span>
                <i style={{ width: `${(h.items / data.topHolders[0].items) * 100}%` }} />
                <b>{h.items}</b>
                <small>{h.types.join(', ')}</small>
              </div>
            )) : nothing(100)}
          </div>
        </Card>
        <Card title="Available inventory" right={<Lg items={[['Ready to give', 'var(--s2)'], ['Check first', '#E0A100']]} />}>
          {data.available.length ? <HBars label="Available inventory" colors={['var(--s2)', '#E0A100']} names={['Ready to give', 'Check first']} rows={data.available.map((a) => ({ key: a.type, name: a.type, parts: [a.ready, a.checkFirst] }))} /> : <Empty text="No spare items" />}
        </Card>
      </div>

      <Sec title="Asset health" right={`today · repairs: ${rng}`} />
      <CompanyHealthCards health={data.health} range={rng} />
      <div className={cx('g2', 'mt')}>
        <Card title="Assets needing attention" right={<button type="button" className={cx('afb')} onClick={onAttention}>View in register</button>}>
          <div className={cx('bd2')} style={{ paddingBottom: 0 }}>
            <div className={cx('hsum')}>
              <div className={cx('hs')}><b>{k.needsAttention.inRepair}</b><span>in repair · {pct(k.needsAttention.inRepair, n)}</span></div>
              <div className={cx('hs')}><b>{dmg ?? DASH}</b><span>damaged{dmg != null ? ` · ${pct(dmg, n)}` : ''}</span></div>
              <div className={cx('hs', !!mis && 'r')}><b>{mis ?? DASH}</b><span>missing{mis != null ? ` · ${pct(mis, n)}` : ''}</span></div>
              <div className={cx('hs')}><b>{k.needsAttention.withLeavers}</b><span>with leavers · {pct(k.needsAttention.withLeavers, n)}</span></div>
              <div className={cx('hs')}><b>{k.needsAttention.unclear}</b><span>unclear records</span></div>
            </div>
          </div>
          <Lg items={[['In repair', 'var(--s3)'], ['Damaged', AMBER.damaged], ['Missing', AMBER.missing], ['With leavers', 'var(--s4)']]} style={{ margin: '4px 16px 0' }} />
          {att.length ? <HBars label="Assets needing attention by type" colors={['var(--s3)', AMBER.damaged, AMBER.missing, 'var(--s4)']} names={['In repair', 'Damaged', 'Missing', 'With leavers']} rows={att.map((t) => ({ key: t.id, name: t.label, parts: [t.inRepair, t.damaged ?? 0, t.missing ?? 0, t.withLeavers] }))} /> : <Empty text="Nothing needs attention" h={100} />}
        </Card>
        <Card title="Repair incidents by month" right={<Sub>{rng}</Sub>}>
          <Lg items={[['Repairs', 'var(--s1)']]} style={{ margin: '10px 16px 0' }} />
          {anyRepairs ? <Cols label="Repair incidents by month" stack cols={data.repairsByMonth.map((m) => ({ key: m.month, label: m.label, prov: prov(m.month) }))} series={[data.repairsByMonth.map((m) => m.count)]} colors={['var(--s1)']} names={['Repairs']} /> : <Empty text="No repairs in these dates" h={200} />}
        </Card>
      </div>
      <div className={cx('g2', 'mt')}>
        <Card title="Age profile by type" right={<Lg items={AGE_NAMES.map((a, i) => [a, AGE_COLORS[i]] as [string, string])} />}>
          {data.ageByType.length ? <HBars label="Age profile by type" colors={AGE_COLORS} names={AGE_NAMES} rows={data.ageByType.map((t) => ({ key: t.type, name: t.type, parts: [...t.buckets] }))} /> : nothing()}
        </Card>
        <Card title="Repairs per 10, by age" right={<Sub>per 10 items</Sub>}>
          <HBars
            label="Repairs per 10, by age"
            right
            names={['Repairs per 10 items']}
            colors={['var(--s2)']}
            fmt={(v) => v.toFixed(1)}
            rows={data.repairsPer10ByAge.map((r) => ({ key: r.bucket, name: r.bucket, parts: [r.per10 ?? 0], colors: [(r.per10 ?? 0) >= 5 ? 'var(--alert)' : 'var(--s2)'], right: `· ${r.items} item${r.items === 1 ? '' : 's'}` }))}
          />
        </Card>
      </div>
      {/* "Right laptop for the job" is hidden: laptop tiers were dropped (owner, 9 Dec 2026). Its code stays in assets-health.tsx. */}
      <div className={cx('mt')}>
        <RepairsByProblemCard health={data.health} />
      </div>

      <Sec title="Configuration" right="what kind of each item we have" />
      <ConfigurationExplorerCard health={data.health} />
      <Card className={cx('mt')} title="Configuration sheet" right={<Sub>{data.configurations.length} most common</Sub>}>
        <div className={cx('tw')}>
          {data.configurations.length ? (
            <table>
              <thead><tr><th>Type</th><th>Company · model</th><th className={cx('n')}>Count</th></tr></thead>
              <tbody>{data.configurations.map((c) => <tr key={`${c.type}|${c.config}`}><td>{c.type}</td><td><b>{c.config}</b></td><td className={cx('n')}>{c.count}</td></tr>)}</tbody>
            </table>
          ) : nothing(100)}
        </div>
      </Card>

      <Sec title="Lifecycle" right="what came in and what left" />
      <div className={cx('g2')}>
        <Card title="Came in and left, by year" right={<Lg items={[['Bought', 'var(--s2)'], ['Rented', 'var(--s4)'], ['Left the company', LEFT]]} />}>
          {L.byYear.length ? <Cols label="Came in and left, by year" cols={L.byYear.map((y) => ({ key: y.year, label: y.year }))} series={[L.byYear.map((y) => y.bought), L.byYear.map((y) => y.rented), L.byYear.map((y) => y.left)]} colors={['var(--s2)', 'var(--s4)', LEFT]} names={['Bought', 'Rented', 'Left the company']} H={220} /> : nothing(220)}
        </Card>
        <Card title="Why items left" right={<Sub>{rng}</Sub>}>
          <Lg items={[['Items', LEFT]]} style={{ margin: '10px 16px 0' }} />
          {L.whyLeft.length ? <HBars label="Why items left" colors={[LEFT]} names={['Items']} rows={L.whyLeft.map((w) => ({ key: w.reason, name: w.reason, parts: [w.count] }))} /> : <Empty text="No item has left" />}
        </Card>
      </div>
      <div className={cx('mt')}>
        <Card title="Given out and returned by month" right={<Lg items={[['Given out', 'var(--s2)'], ['Returned', 'var(--s4)']]} />}>
          {anyMoves ? <Cols label="Given out and returned by month" cols={L.movesByMonth.map((m) => ({ key: m.month, label: m.label, prov: prov(m.month) }))} series={[L.movesByMonth.map((m) => m.given), L.movesByMonth.map((m) => m.returned)]} colors={['var(--s2)', 'var(--s4)']} names={['Given out', 'Returned']} /> : <Empty text="No movements in these dates" h={200} />}
        </Card>
      </div>

      <Sec title="Money" right="owned and rented" />
      <div className={cx('g2')}>
        <Card title="Value by category" right={<Lg items={[['Bought value', 'var(--s2)'], ['Rent a year', 'var(--s4)']]} />}>
          {M.valueByType.length ? <HBars label="Value by type" colors={['var(--s2)', 'var(--s4)']} names={['Bought value', 'Rent a year']} fmt={inrShort} rows={M.valueByType.filter((v) => v.bought || v.rentYear).map((v) => ({ key: v.type, name: v.type, parts: [v.bought ?? 0, v.rentYear ?? 0] }))} /> : nothing()}
        </Card>
        <Card title="Rent by month" right={<Lg items={[['Rent', 'var(--s4)']]} />}>
          {anyRent ? <Cols label="Rent by month" stack fmt={inrShort} cols={M.rentByMonth.map((m) => ({ key: m.month, label: m.label, prov: prov(m.month) }))} series={[M.rentByMonth.map((m) => m.amount)]} colors={['var(--s4)']} names={['Rent']} /> : <Empty text="No rent recorded" h={200} />}
        </Card>
      </div>
      <div className={cx('g2', 'mt')}>
        <Card title="Rent vs buying" right={<Sub>today</Sub>}>
          <div className={cx('tw')}>
            <table>
              <thead><tr><th>Items</th><th className={cx('n')}>Count</th><th className={cx('n')}>Money</th></tr></thead>
              <tbody>
                <tr><td>Rented</td><td className={cx('n')}>{M.rentVsBuy.rented.items}</td><td className={cx('n')}>{rentAll == null ? DASH : `${inrShort(rentAll)} a year`}</td></tr>
                <tr><td>Owned</td><td className={cx('n')}>{M.rentVsBuy.owned.items}</td><td className={cx('n')}>{M.rentVsBuy.owned.value == null ? DASH : `${inrShort(M.rentVsBuy.owned.value)} paid`}</td></tr>
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="By vendor" right={<Lg items={[['Bought', 'var(--s2)'], ['Rented', 'var(--s4)']]} />}>
          {M.byVendor.length ? <HBars label="By vendor" colors={['var(--s2)', 'var(--s4)']} names={['Bought', 'Rented']} rows={M.byVendor.map((v) => ({ key: v.vendor, name: v.vendor, parts: [v.bought, v.rented] }))} /> : nothing()}
        </Card>
      </div>
      <div className={cx('mt')}>
        <Card title="Handled by admin" right={<Lg items={[['Given out', 'var(--s2)'], ['Taken back', 'var(--s4)'], ['Repairs logged', 'var(--s3)']]} />}>
          {data.handledByAdmin.length ? <HBars label="Handled by admin" colors={['var(--s2)', 'var(--s4)', 'var(--s3)']} names={['Given out', 'Taken back', 'Repairs logged']} rows={data.handledByAdmin.map((h) => ({ key: h.actor, name: h.actor, parts: [h.given, h.taken, h.repairs] }))} /> : <Empty text="Nothing recorded in these dates" h={100} />}
        </Card>
      </div>

      <Sec title="Records" right="how complete our data is" />
      <div className={cx('g2')}>
        <Card title="One item's story" right={<button type="button" className={cx('afb')} onClick={onAttention}>Open the register</button>}>
          <div className={cx('bd2')}><Empty text="Open any item in the Asset register to see its story" h={120} /></div>
        </Card>
        <Card title="Asset data completeness" right={<Sub>Fix in Data Health</Sub>}>
          <div className={cx('bd2')}>
            {data.completeness.length ? (() => {
              const filled = data.completeness.reduce((s, c) => s + c.filled, 0);
              const total = data.completeness.reduce((s, c) => s + c.total, 0);
              return (
                <>
                  <div className={cx('cmpk')}><b>{total ? `${((filled / total) * 100).toFixed(0)}%` : DASH}</b><span>of the fields we track are filled</span></div>
                  <div>
                    {data.completeness.map((c) => {
                      const p = c.total ? (c.filled / c.total) * 100 : 0;
                      const miss = c.total - c.filled;
                      return (
                        <div key={c.field} className={cx('cmr')}>
                          <span>{c.label}</span>
                          <div className={cx('pv')}><i style={{ width: `${p}%`, background: p >= 98 ? 'var(--s2)' : p >= 90 ? '#E0A100' : 'var(--alert)' }} /></div>
                          <b>{c.total ? `${p.toFixed(0)}%` : DASH}</b>
                          <small>{miss ? `${miss} missing` : 'complete'}</small>
                        </div>
                      );
                    })}
                  </div>
                </>
              );
            })() : <Empty text="No data for these filters" h={80} />}
          </div>
        </Card>
      </div>
    </div>
  );
}
