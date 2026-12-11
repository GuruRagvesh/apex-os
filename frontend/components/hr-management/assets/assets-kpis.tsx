'use client';

// The Assets KPI cards in the design's three groups: What we have (today),
// Health (today) and Money, with the design's small pictures (owned/rented
// bar, rings, dots, mini bars). Numbers come from the server; a figure that
// needs the schema change, or has no data, shows "—", never 0.
import type { ReactNode } from 'react';
import type { AssetsTabData } from './assets-types';
import { DASH, IN, cx, inrShort } from './assets-ui';
import { tipText, useCountUp, useTip } from '../people/people-ui';

function Card({ label, tip, bad, value, viz, sub }: { label: string; tip: ReactNode; bad?: boolean; value: ReactNode; viz?: ReactNode; sub: ReactNode }) {
  const tipProps = useTip();
  return (
    <div className={cx('kc', 'k2', bad && 'bad')} tabIndex={0} {...tipProps(tip)}>
      <div className={cx('kl')}>{label}</div>
      <div className={cx('kr')}>
        <div className={cx('kv', 'num')}>{value}</div>
        <div className={cx('kvz')}>{viz}</div>
      </div>
      <div className={cx('ks')}>{sub}</div>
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

function Ring({ pct }: { pct: number | null }) {
  return (
    <svg className={cx('ring')} viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="16" className={cx('rb')} />
      <circle cx="20" cy="20" r="16" className={cx('rf')} pathLength={100} strokeDasharray={`${pct == null ? 0 : pct.toFixed(1)} 100`} />
    </svg>
  );
}

function Dots({ on, n = 10 }: { on: number; n?: number }) {
  return <div className={cx('dots')} aria-hidden="true">{Array.from({ length: n }, (_, k) => <i key={k} style={{ ['--i' as string]: k }} className={cx(k < on && 'on')} />)}</div>;
}

function Bars({ values, colors }: { values: Array<number | null>; colors?: string[] }) {
  const mx = Math.max(1, ...values.map((v) => v ?? 0));
  return <div className={cx('mb5')} aria-hidden="true">{values.map((v, i) => <i key={i} style={{ height: Math.max(2, ((v ?? 0) / mx) * 24), ...(colors ? { background: colors[i] } : null) }} />)}</div>;
}

const whole = (v: number) => IN(v);
const pct1 = (v: number) => `${v.toFixed(1)}%`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "₹1.2L", or "—" when nothing is written down. */
const money = (v: number | null | undefined) => (v == null ? DASH : inrShort(v));
const items = (n: number) => `${n} item${n === 1 ? '' : 's'}`;

/** `onRentMissing`: open the register on the rented items with no rent (the sub-line's link). */
export function AssetsKpis({ data, onRentMissing }: { data: AssetsTabData; onRentMissing?: () => void }) {
  const k = data.kpis;
  const na = k.needsAttention;
  const n = k.total;
  const inUsePct = n ? (k.inUse / n) * 100 : null;
  // Every type named laptop, in any case ("Laptop" and "LAPTOP" are both laptops).
  const laptopLines = data.available.filter((a) => a.type.trim().toLowerCase() === 'laptop');
  const laptopsReady = laptopLines.length ? laptopLines.reduce((s, a) => s + a.ready, 0) : data.available.length ? 0 : undefined;
  const rc = k.repairCost;
  const repairs = rc.count ?? data.repairsByMonth.reduce((s, m) => s + m.count, 0);
  const rentMonth = MONTHS[Number(data.range.today.slice(5, 7)) - 1];
  const rent = k.monthlyRent;
  const rentMissing = rent.missing ?? 0;
  const worth = k.unassignedValue;
  const notWorking = k.healthRate.total - k.healthRate.healthy;
  // A figure the server did not send (an older response) reads "—", never 0.
  const num = (v: number | null | undefined) => <b>{v ?? DASH}</b>;
  return (
    <section className={cx('kpis', 'kg')} aria-label="Key numbers">
      <Group title="What we have · today" d={0}>
        <Card
          label="Total assets"
          tip={tipText('Total assets', 'Every item Apex records today, owned and rented. Retired items (returned to the vendor, scrapped, sold or lost) are not counted.')}
          value={<Count value={n} format={whole} />}
          viz={n ? <div className={cx('sbar')}><i style={{ width: `${(k.byOwnership.owned / n) * 100}%`, background: 'var(--s2)' }} /><i style={{ width: `${(k.byOwnership.rented / n) * 100}%`, background: 'var(--s4)' }} /></div> : null}
          sub={<>{data.byType.length} type{data.byType.length === 1 ? '' : 's'} · <span className={cx('term')}>owned</span> <b>{k.byOwnership.owned}</b> · <span className={cx('term')}>rented</span> <b>{k.byOwnership.rented}</b></>}
        />
        <Card
          label="In use"
          tip={tipText('In use', 'Share of items given to a current employee. The rest are spare, in repair or still with leavers. People = distinct current holders, counted by person; a holder written on the item who matches no one in Apex is counted once by name.')}
          value={<Count value={inUsePct} format={pct1} />}
          viz={<Ring pct={inUsePct} />}
          sub={<><b>{k.inUse}</b> items · held by {num(k.inUseHolders)} {k.inUseHolders === 1 ? 'person' : 'people'}</>}
        />
        <Card
          label="Spare"
          tip={tipText('Spare', 'Items in the office, not given to anyone. Compared with joiners starting in the next 30 days.')}
          value={<Count value={k.spare} format={whole} />}
          viz={<Dots on={Math.min(10, k.spare)} n={Math.min(10, k.spare)} />}
          sub={<><b>{n ? `${((k.spare / n) * 100).toFixed(1)}%` : DASH}</b> · <b>{laptopsReady ?? DASH}</b> laptops ready</>}
        />
      </Group>
      <Group title="Health · today" d={1}>
        <Card
          label="Needs attention"
          bad={na.alert}
          tip={tipText(
            'Needs attention',
            <>Items in repair, still with a leaver, with an unclear record, damaged or missing. Each item counts once.<br />In repair: <b>{na.inRepair}</b> · With leavers: <b>{na.withLeavers}</b> · Unclear: <b>{na.unclear}</b> · Damaged: {num(na.damaged)} · Missing: {num(na.missing)}<br />Red when an item is missing or a repair has been out more than {data.assumptions.longRepairDays} days.</>,
          )}
          value={<Count value={na.count} format={whole} />}
          viz={<Bars values={[na.inRepair, na.damaged ?? null, na.missing ?? null, na.withLeavers]} colors={['var(--s3)', '#E07A7E', 'var(--alert)', 'var(--s4)']} />}
          sub={<><b>{na.inRepair}</b> repair · {num(na.damaged)} damaged · {num(na.missing)} missing · <b>{na.withLeavers}</b> leavers</>}
        />
        <Card
          label="Health rate"
          tip={tipText('Health rate', 'Items needing nothing ÷ all items. Not healthy: in repair, with a leaver, unclear record, damaged or missing.')}
          value={<Count value={k.healthRate.pct} format={pct1} />}
          viz={<Ring pct={k.healthRate.pct} />}
          sub={k.healthRate.total ? <><b>{k.healthRate.healthy}</b> working or spare · <b>{notWorking}</b> not working</> : DASH}
        />
        <Card
          label={`Unassigned ${data.assumptions.unassignedDays}+ days`}
          tip={tipText(`Unassigned ${data.assumptions.unassignedDays}+ days`, `Spare items nobody has used for more than ${data.assumptions.unassignedDays} days (since their last return, or since they were registered). Stock we may not need. Worth = purchase price of the owned ones; rented items have no price to add${worth?.rented ? ` (${items(worth.rented)} rented)` : ''}.`)}
          value={<Count value={k.unassigned90} format={whole} />}
          viz={<Dots on={Math.round((k.unassigned90 / Math.max(1, k.spare)) * 10)} />}
          sub={<>of <b>{k.spare}</b> spare · worth <b>{money(worth?.amount)}</b>{worth?.missing ? <> · not recorded for <b>{worth.missing}</b></> : null}{worth && worth.amount == null && !worth.missing && k.unassigned90 ? ' (rented, no price)' : ''}</>}
        />
      </Group>
      <Group title="Money" d={2}>
        <Card
          label="Monthly rent"
          tip={tipText('Monthly rent', `The monthly rent written on each rented item in stock, added up (retired items left out). "—" when no rented item has a rent written down. Bars = rent paid in the last 6 months (to ${rentMonth}).`)}
          value={<Count value={rent.amount} format={inrShort} />}
          viz={<Bars values={rent.bars.map((b) => b.amount)} colors={rent.bars.map(() => 'var(--s4)')} />}
          sub={<>
            <b>{rent.items ?? k.byOwnership.rented}</b> rented items
            {rentMissing ? <> · {onRentMissing ? <button type="button" className={cx('lnk')} onClick={onRentMissing}>Rent not recorded for {items(rentMissing)}</button> : <>Rent not recorded for {items(rentMissing)}</>}</> : null}
          </>}
        />
        <Card
          label="Repair cost"
          tip={tipText('Repair cost', `Final cost (or the estimate, when there is no final cost) of repairs reported in the dates picked, on the items shown. Days out = back from repair minus reported, for ${rc.completed ?? 0} back; ${rc.open ?? 0} still open counted to today; cancelled repairs left out. Bars = by month.`)}
          value={<Count value={rc.amount} format={inrShort} />}
          viz={<Bars values={rc.bars.slice(-6).map((b) => b.amount)} colors={rc.bars.slice(-6).map(() => 'var(--s2)')} />}
          sub={repairs ? <><b>{repairs}</b> repair{repairs === 1 ? '' : 's'} · avg <b>{rc.avgDaysOut == null ? DASH : rc.avgDaysOut}</b> days out{rc.missingCost ? <> · cost not recorded for <b>{rc.missingCost}</b></> : null}</> : 'No repairs in these dates'}
        />
      </Group>
    </section>
  );
}
