'use client';

// Asset analytics cards drawn from the server's `health` block, after the
// owner's design (hr-assets.html: hbChart, relChart, probChart, specHeat; see
// docs/hr-management/00-design-inventory.md, Assets). Health and repair rate
// share one type picker, as in the design. A company, problem or spec that is
// not recorded is its own "Not recorded" row, never dropped and never 0. No
// red: the design's "highest repair rate in red" has no owner threshold yet.
import { useState, type ReactNode } from 'react';
import type { AssetsHealth } from './assets-types';
import { Card, DASH, Empty, HBars, Lg, AMBER, cx, inrShort } from './assets-ui';

const GREY = '#C9D3CE';
const TYPE_COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s5)', '#3A3F3C', '#7A8580', '#B9C4BF'];
/** The design greys out companies with fewer items than this ("too few to compare"). */
export const SMALL_SAMPLE = 5;
export const NOT_RECORDED = 'Not recorded';
const OLD = 'Not available from the server yet';

const Sub = ({ children }: { children: ReactNode }) => <span className={cx('sub')}>{children}</span>;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** More choices than this show as a dropdown. */
const MAX_BUTTONS = 4;

function Toggle<T extends string>({ items, value, onPick, label }: { items: Array<[T, string]>; value: T; onPick: (v: T) => void; label: string }) {
  if (items.length < 2) return null;
  // A row of buttons only fits a few choices; with more it wrapped under the chart (audit, 9 Dec 2026).
  if (items.length > MAX_BUTTONS) {
    return (
      <select className={cx('tgsel')} aria-label={label} value={value} onChange={(e) => onPick(e.target.value as T)}>
        {items.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    );
  }
  return (
    <div className={cx('tg')} role="group" aria-label={label}>
      {items.map(([id, name]) => <button key={id} type="button" className={cx(id === value && 'on')} aria-pressed={id === value} onClick={() => onPick(id)}>{name}</button>)}
    </div>
  );
}

/** Types in the server's order (most items first), with the one picked kept when it is still there. */
function useTypePick(types: Array<[string, string]>) {
  const [picked, setPicked] = useState<string | null>(null);
  const current = types.find(([id]) => id === picked)?.[0] ?? types[0]?.[0] ?? '';
  return [current, setPicked] as const;
}

/** "Health by company" and "Repair rate, by company", side by side, one type at a time. */
export function CompanyHealthCards({ health, range }: { health: AssetsHealth | undefined; range: string }) {
  const rows = health?.byCompany ?? [];
  const types: Array<[string, string]> = [...new Map(rows.map((r) => [r.typeId, r.type])).entries()];
  const [typeId, setType] = useTypePick(types);
  const typeName = types.find(([id]) => id === typeId)?.[1] ?? '';
  const mine = rows.filter((r) => r.typeId === typeId);
  const total = mine.reduce((s, r) => s + r.items, 0);
  const healthy = mine.reduce((s, r) => s + r.healthy, 0);
  const unnamed = mine.find((r) => r.brand === null);
  const name = (b: string | null) => b ?? NOT_RECORDED;
  const empty = (h: number) => <Empty text={health ? 'No data for these filters' : OLD} h={h} />;
  const picker = <Toggle label="Type" items={types} value={typeId} onPick={setType} />;
  return (
    <>
      <div className={cx('g2')}>
        <Card title="Health by company" right={<div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{picker}<Sub>{typeName ? `${typeName} · today` : DASH}</Sub></div>}>
          <Lg items={[['Healthy (working or spare)', 'var(--s2)'], ['In repair', 'var(--s3)'], ['Damaged', AMBER.damaged], ['Missing', AMBER.missing], ['With leavers', 'var(--s4)']]} style={{ margin: '10px 16px 0' }} />
          {mine.length ? (
            <HBars
              label={`Health by company, ${typeName}`}
              right
              colors={['var(--s2)', 'var(--s3)', AMBER.damaged, AMBER.missing, 'var(--s4)']}
              names={['Healthy (working or spare)', 'In repair', 'Damaged', 'Missing', 'With leavers']}
              rows={mine.map((r) => ({
                key: name(r.brand),
                name: name(r.brand),
                parts: [r.healthy, r.inRepair, r.damaged, r.missing, r.withLeavers],
                right: `· ${Math.round((r.healthy / r.items) * 100)}% healthy${r.items < SMALL_SAMPLE ? ' · small sample' : ''}`,
              }))}
            />
          ) : empty(220)}
        </Card>
        <Card title="Repair rate, by company" right={<Sub>{typeName ? `${typeName} · ${range}` : DASH}</Sub>}>
          {mine.length ? (
            <HBars
              label={`Repair rate by company, ${typeName}`}
              right
              names={['Repairs per 10 items']}
              colors={['var(--s2)']}
              fmt={(v) => v.toFixed(1)}
              rows={mine.map((r) => ({
                key: name(r.brand),
                name: name(r.brand),
                parts: [r.per10 ?? 0],
                colors: [r.items < SMALL_SAMPLE ? GREY : 'var(--s2)'],
                right: `· ${plural(r.items, 'item')} · ${plural(r.repairs, 'repair')}${r.items < SMALL_SAMPLE ? ' · too few to compare' : ''}`,
              }))}
            />
          ) : empty(220)}
        </Card>
      </div>
      {mine.length > 0 && (
        <div className={cx('meta2')} style={{ margin: '6px 4px 0' }}>
          <b>{total ? Math.round((healthy / total) * 100) : 0}%</b> of {typeName.toLowerCase()} items healthy (working or spare) · <b>{total - healthy}</b> need attention
          {unnamed ? <> · <b>{unnamed.items}</b> with the company (make) not recorded on the item</> : null}
          {' '}· companies with under {SMALL_SAMPLE} items are too few to compare
        </div>
      )}
    </>
  );
}

/** "Repairs by problem": repairs reported in the dates picked, split by item type, with the cost written down. */
export function RepairsByProblemCard({ health }: { health: AssetsHealth | undefined }) {
  const p = health?.byProblem;
  const colors = (p?.types ?? []).map((_, i) => TYPE_COLORS[i % TYPE_COLORS.length]);
  return (
    <Card title="Repairs by problem" right={<Sub>Repairs</Sub>}>
      {p?.rows.length ? (
        <>
          <Lg items={p.types.map((t, i) => [t, colors[i]] as [string, string])} style={{ margin: '10px 16px 0' }} />
          <HBars
            label="Repairs by problem"
            right
            colors={colors}
            names={p.types}
            rows={p.rows.map((r) => ({ key: r.problem ?? NOT_RECORDED, name: r.problem ?? NOT_RECORDED, parts: r.byType, right: r.cost === null ? '· cost not recorded' : `· ${inrShort(r.cost)}` }))}
          />
        </>
      ) : <Empty text={health ? 'No repairs in these dates' : OLD} h={300} />}
    </Card>
  );
}

/** "Right laptop for the job": waits for the owner's speed levels per role (a decision, not a schema change). */
export function RightLaptopCard() {
  return (
    <Card title="Right laptop for the job" right={<Sub>{DASH}</Sub>}>
      <Empty text={<span><b>Needs speed levels per role from the owner (decision pending)</b><br />Which laptop is fast enough for each role is an owner decision; nothing is guessed here.</span>} h={300} />
    </Card>
  );
}

/** "Configuration explorer": pick a type with specs, then a spec; bars count the items with each value. */
export function ConfigurationExplorerCard({ health }: { health: AssetsHealth | undefined }) {
  const cfg = health?.configurations ?? [];
  const [typeId, setType] = useTypePick(cfg.map((c) => [c.typeId, c.type]));
  const [dim, setDim] = useState<'ramGb' | 'storageGb' | 'cpu'>('ramGb');
  const t = cfg.find((c) => c.typeId === typeId);
  const d = t?.dims.find((x) => x.key === dim) ?? t?.dims[0];
  return (
    <Card
      title="Configuration explorer"
      right={t ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Toggle label="Type" items={cfg.map((c) => [c.typeId, c.type])} value={typeId} onPick={setType} />
          <Toggle<'ramGb' | 'storageGb' | 'cpu'> label="Spec" items={t.dims.map((x) => [x.key, x.label])} value={d?.key ?? 'ramGb'} onPick={setDim} />
        </div>
      ) : undefined}
    >
      {t && d ? (
        <>
          <Lg items={[['Working or spare', 'var(--s2)'], ['Needs attention', 'var(--s4)']]} style={{ margin: '10px 16px 0' }} />
          <HBars
            label={`Configuration explorer, ${t.type} by ${d.label}`}
            colors={['var(--s2)', 'var(--s4)']}
            names={['Working or spare', 'Needs attention']}
            rows={d.values.map((v) => ({ key: v.value, name: v.value, parts: [v.items - v.attention, v.attention] }))}
          />
          <div className={cx('meta2')} style={{ margin: '0 16px 12px' }}>
            <b>{t.specsRecorded} of {t.items}</b> {t.type.toLowerCase()} items have specs recorded · &quot;Not recorded&quot; = specs written without this value
          </div>
        </>
      ) : <Empty text={health ? 'No items of a type with specs in these filters' : OLD} h={260} />}
    </Card>
  );
}

/** The two holder figures; "—" with the reason when there is nothing to count. */
export function holderStats(health: AssetsHealth | undefined): Array<{ value: string; label: string; why: string | null }> {
  const h = health?.holders;
  return [
    { value: h?.noComputer != null ? String(h.noComputer) : DASH, label: 'have no laptop or PC', why: h ? h.noComputerWhy : OLD },
    { value: h?.itemsPerHolder != null ? h.itemsPerHolder.toFixed(1) : DASH, label: 'items per holder', why: h ? h.itemsPerHolderWhy : OLD },
  ];
}
