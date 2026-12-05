'use client';

// The Assets KPI cards in the design's three groups: What we have (today),
// Health (today) and Money. Numbers come from the server; a figure that needs
// the schema change, or has no data, shows "—", never 0.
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

function Bars({ values }: { values: number[] }) {
  const mx = Math.max(1, ...values);
  return (
    <div className={cx('mb2')} style={{ display: 'flex', alignItems: 'flex-end', gap: 2 }}>
      {values.map((v, i) => <i key={i} style={{ height: Math.max(2, (v / mx) * 24), width: 6 }} />)}
    </div>
  );
}

const whole = (v: number) => IN(v);

export function AssetsKpis({ data }: { data: AssetsTabData }) {
  const k = data.kpis;
  const na = k.needsAttention;
  const inUsePct = k.total ? (k.inUse / k.total) * 100 : 0;
  return (
    <section className={cx('kpis', 'kg')} aria-label="Key numbers">
      <Group title="What we have · today" d={0}>
        <Card
          label="Total assets"
          tip={tipText('Total assets', 'Every item Apex records today, owned and rented. Items returned to the vendor or scrapped are not counted.')}
          value={<Count value={k.total} format={whole} />}
          sub={<><b>{k.byOwnership.owned}</b> owned · <b>{k.byOwnership.rented}</b> rented</>}
        />
        <Card
          label="In use"
          tip={tipText('In use', 'Items given to a current employee. The rest are spare, in repair or still with leavers.')}
          value={<Count value={k.inUse} format={whole} />}
          viz={<div className={cx('pbar')}><i style={{ width: `${inUsePct}%` }} /></div>}
          sub={k.total ? <><b>{Math.round(inUsePct)}%</b> of all items</> : DASH}
        />
        <Card
          label="Spare"
          tip={tipText('Spare', 'Items in the office, not given to anyone. Compared with joiners starting in the next 30 days.')}
          value={<Count value={k.spare} format={whole} />}
          sub={<><b>{k.joinersNext30}</b> joiner{k.joinersNext30 === 1 ? '' : 's'} in the next 30 days</>}
        />
      </Group>
      <Group title="Health · today" d={1}>
        <Card
          label="Needs attention"
          bad={na.alert}
          tip={tipText(
            'Needs attention',
            <>Items in repair, still with a leaver, or with an unclear record.<br />In repair: <b>{na.inRepair}</b> · With leavers: <b>{na.withLeavers}</b> · Unclear: <b>{na.unclear}</b><br />Damaged and missing need the schema change, so they are not counted yet.<br />Red when a repair has been out more than {data.assumptions.longRepairDays} days.</>,
          )}
          value={<Count value={na.count} format={whole} />}
          sub={<>{na.longRepairs ? <><b>{na.longRepairs}</b> repair{na.longRepairs === 1 ? '' : 's'} out {data.assumptions.longRepairDays}+ days</> : <>repair <b>{na.inRepair}</b> · leavers <b>{na.withLeavers}</b></>}</>}
        />
        <Card
          label="Health rate"
          tip={tipText('Health rate', 'Items not needing attention ÷ all items. Damaged and missing are not counted until the schema change.')}
          value={<Count value={k.healthRate.pct} format={(v) => `${v.toFixed(1)}%`} />}
          viz={<div className={cx('pbar')}><i style={{ width: `${k.healthRate.pct ?? 0}%` }} /></div>}
          sub={k.healthRate.total ? <><b>{k.healthRate.healthy}</b> of <b>{k.healthRate.total}</b> items</> : DASH}
        />
        <Card
          label={`Unassigned ${data.assumptions.unassignedDays}+ days`}
          tip={tipText(`Unassigned ${data.assumptions.unassignedDays}+ days`, `Spare items nobody has used for more than ${data.assumptions.unassignedDays} days (since their last return, or since they were registered). Stock we may not need.`)}
          value={<Count value={k.unassigned90} format={whole} />}
          sub={<>of <b>{k.spare}</b> spare</>}
        />
      </Group>
      <Group title="Money" d={2}>
        <Card
          label="Monthly rent"
          tip={tipText('Monthly rent', 'Rent recorded for this month for rented items; "—" until this month is recorded. Bars = last 6 months.')}
          value={<Count value={k.monthlyRent.amount} format={inrShort} />}
          viz={<Bars values={k.monthlyRent.bars.map((b) => b.amount)} />}
          sub={k.monthlyRent.amount == null ? 'Not recorded for this month' : 'this month'}
        />
        <Card
          label="Repair cost"
          tip={tipText('Repair cost', 'Final cost (or the estimate, when there is no final cost) of repairs reported in the dates picked. Bars = by month.')}
          value={<Count value={k.repairCost.amount} format={inrShort} />}
          viz={<Bars values={k.repairCost.bars.slice(-6).map((b) => b.amount)} />}
          sub="in the dates picked"
        />
      </Group>
    </section>
  );
}
