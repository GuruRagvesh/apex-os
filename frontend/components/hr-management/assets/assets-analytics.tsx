'use client';

// Asset analytics, in the design's sections: Next 30 days, Inventory,
// Allocation, Asset health, Configuration, Lifecycle, Money and Records.
// Rows are counted on the server; the browser only draws them. Parts the
// existing tables cannot answer show "Needs the approved schema change".
// Clicking a type filters the page; "View in register" opens the register.
import type { ReactNode } from 'react';
import type { AssetsTabData } from './assets-types';
import { ChartCard, HiddenTable, Legend } from '../people/people-charts';
import { rangeLabel } from '../people/people-range';
import { Columns, DASH, NeedsSchema, StackRows, cx, day, inr, inrShort } from './assets-ui';
import { Empty } from '../attendance/attendance-ui';

const C = { inUse: 'var(--s1)', spare: 'var(--s2)', reserved: 'var(--s3)', repair: 'var(--s4)', leavers: 'var(--alert)' };
const AGE_COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--alert)', 'var(--faint)'];
const AGE_NAMES = ['Under 1 y', '1–2 y', '2–3 y', '3–4 y', '4+ y', 'Unknown'];

function Sec({ title, right }: { title: string; right: string }) {
  return (
    <div className={cx('sec')}>
      <h2>{title}</h2>
      <span>{right}</span>
    </div>
  );
}

function Table({ head, rows, num = [] }: { head: string[]; rows: ReactNode[][]; num?: number[] }) {
  return (
    <div className={cx('tw')}>
      <table className={cx('rTab')}>
        <thead><tr>{head.map((h, i) => <th key={h} className={num.includes(i) ? cx('num') : undefined}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={num.includes(j) ? cx('num') : undefined}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

const nothing = (h = 140) => <Empty text="No data for these filters" h={h} />;

export function AssetsAnalytics({ data, onType, onAttention, onDepartment }: { data: AssetsTabData; onType: (typeId: string) => void; onAttention: () => void; onDepartment: (id: string) => void }) {
  const rng = rangeLabel(data.range.fromMonth, data.range.toMonth);
  const n = data.next30;
  const L = data.lifecycle;
  const M = data.money;
  const anyRepairs = data.repairsByMonth.some((m) => m.count);
  const anyMoves = L.movesByMonth.some((m) => m.given || m.returned);
  const anyRent = M.rentByMonth.some((m) => m.amount);

  return (
    <div>
      <ChartCard title="Next 30 days" info="Joiners starting in the next 30 days and how many items they already have; leavers in the next 30 days who still hold items." right={<span className={cx('sub')}>from today</span>}>
        <div className={cx('g2')}>
          <div>
            <h4 style={{ margin: '0 0 6px', fontSize: 13 }}>Joiners who need kit</h4>
            {n.joiners.length ? <Table head={['Person', 'Department', 'Starts', 'Items now']} num={[3]} rows={n.joiners.map((j) => [j.name, j.department ?? DASH, day(j.joinsOn), j.items])} /> : <Empty text="No joiners in the next 30 days" h={90} />}
          </div>
          <div>
            <h4 style={{ margin: '0 0 6px', fontSize: 13 }}>Returns due from leavers</h4>
            {n.leavers.length ? <Table head={['Person', 'Department', 'Last day', 'Items held']} num={[3]} rows={n.leavers.map((j) => [j.name, j.department ?? DASH, day(j.leavesOn), j.items])} /> : <Empty text="No leaver holds items" h={90} />}
          </div>
        </div>
      </ChartCard>

      <Sec title="Inventory" right="what we own · tap a type to filter the page" />
      <div className={cx('g2')}>
        <ChartCard title="Assets by type" info="Items of each type today. Tap a type to filter the whole page." right={<span className={cx('sub')}>Items</span>}>
          {data.byType.length ? <StackRows label="Assets by type" onPick={onType} rows={data.byType.map((t) => ({ key: t.id, name: t.label, parts: [{ v: t.total, color: 'var(--s1)', name: 'items' }] }))} /> : nothing()}
          <HiddenTable caption="Assets by type" head={['Type', 'Items']} rows={data.byType.map((t) => [t.label, t.total])} />
        </ChartCard>
        <ChartCard title="Condition by type" info="Where each type's items are today. Damaged and Missing need the schema change." right={<Legend items={[['In use', C.inUse], ['Spare', C.spare], ['In repair', C.repair], ['With leavers', C.leavers]]} />}>
          {data.byType.length ? (
            <StackRows
              label="Condition by type"
              onPick={onType}
              rows={data.byType.map((t) => ({ key: t.id, name: t.label, parts: [{ v: t.inUse, color: C.inUse, name: 'In use' }, { v: t.spare + t.reserved, color: C.spare, name: 'Spare' }, { v: t.inRepair, color: C.repair, name: 'In repair' }, { v: t.withLeavers, color: C.leavers, name: 'With leavers' }] }))}
            />
          ) : nothing()}
          <HiddenTable caption="Condition by type" head={['Type', 'In use', 'Spare', 'In repair', 'With leavers']} rows={data.byType.map((t) => [t.label, t.inUse, t.spare + t.reserved, t.inRepair, t.withLeavers])} />
        </ChartCard>
      </div>

      <Sec title="Allocation" right="who and which department uses what" />
      <div className={cx('g2')}>
        <ChartCard title="Assets by department" info="Items held by people in each department (the holder's department today), and items per person. Tap a department to filter the page." right={<span className={cx('sub')}>Items · per person</span>}>
          {data.byDepartment.length ? (
            <StackRows label="Assets by department" onPick={(id) => id !== 'unmatched' && onDepartment(id)} rows={data.byDepartment.map((d) => ({ key: d.id, name: `${d.label} (${d.perPerson ?? DASH}/person)`, parts: [{ v: d.items - d.inRepair - d.withLeavers, color: C.inUse, name: 'In use' }, { v: d.inRepair, color: C.repair, name: 'In repair' }, { v: d.withLeavers, color: C.leavers, name: 'With leavers' }] }))} />
          ) : nothing()}
          <HiddenTable caption="Assets by department" head={['Department', 'Items', 'People', 'Per person']} rows={data.byDepartment.map((d) => [d.label, d.items, d.people, d.perPerson ?? DASH])} />
        </ChartCard>
        <ChartCard title="Available inventory" info="Spare items ready to give, and those whose last return noted a problem (check first)." right={<Legend items={[['Ready to give', C.spare], ['Check first', C.repair]]} />}>
          {data.available.length ? <StackRows label="Available inventory" rows={data.available.map((a) => ({ key: a.type, name: a.type, parts: [{ v: a.ready, color: C.spare, name: 'Ready to give' }, { v: a.checkFirst, color: C.repair, name: 'Check first' }] }))} /> : <Empty text="No spare items" h={140} />}
        </ChartCard>
      </div>
      <ChartCard className={cx('mt')} title="Asset allocation by employee" info="The people holding the most items today." right={<span className={cx('sub')}>Top 12</span>}>
        {data.topHolders.length ? <Table head={['Person', 'Department', 'Items', 'Types']} num={[2]} rows={data.topHolders.map((h) => [h.person.name, h.person.department ?? DASH, h.items, h.types.join(', ')])} /> : nothing(100)}
      </ChartCard>

      <Sec title="Asset health" right={`today · repairs: ${rng}`} />
      <ChartCard
        title="Assets needing attention"
        info="Items in repair, still with a leaver, or with an unclear record, longest first."
        right={<button type="button" className={cx('btn')} onClick={onAttention}>View in register</button>}
      >
        {data.attention.length ? (
          <Table
            head={['Item', 'Type', 'Why', 'Held by', 'Since', 'Days']}
            num={[5]}
            rows={data.attention.slice(0, 10).map((a) => [a.code, a.type, a.reason === 'IN_REPAIR' ? 'In repair' : a.reason === 'WITH_LEAVER' ? 'With a leaver' : 'Unclear record', a.holder?.name ?? DASH, day(a.since), a.days ?? DASH])}
          />
        ) : <Empty text="Nothing needs attention" h={100} />}
      </ChartCard>
      <div className={cx('g2', 'mt')}>
        <ChartCard title="Repair incidents by month" info="Repairs reported each month in the dates picked." right={<span className={cx('sub')}>Repairs</span>}>
          {anyRepairs ? <Columns label="Repair incidents by month" cols={data.repairsByMonth.map((m) => ({ key: m.month, label: m.label, values: [m.count] }))} series={[{ name: 'Repairs', color: C.repair }]} /> : <Empty text="No repairs in these dates" h={150} />}
          <HiddenTable caption="Repair incidents by month" head={['Month', 'Repairs', 'Cost']} rows={data.repairsByMonth.map((m) => [m.label, m.count, inr(m.cost)])} />
        </ChartCard>
        <ChartCard title="Age profile by type" info="Age from the date bought or rented. Unknown = no date recorded." right={<Legend items={AGE_NAMES.map((a, i) => [a, AGE_COLORS[i]])} />}>
          {data.ageByType.length ? <StackRows label="Age profile by type" rows={data.ageByType.map((t) => ({ key: t.type, name: t.type, parts: t.buckets.map((v, i) => ({ v, color: AGE_COLORS[i], name: AGE_NAMES[i] })) }))} /> : nothing()}
        </ChartCard>
        <ChartCard title="Repairs per 10, by age" info="Repairs ever recorded per 10 items of each age. Shows when items start to fail." right={<span className={cx('sub')}>Per 10 items</span>}>
          <Table head={['Age', 'Items', 'Repairs', 'Per 10']} num={[1, 2, 3]} rows={data.repairsPer10ByAge.map((r) => [r.bucket, r.items, r.repairs, r.per10 ?? DASH])} />
        </ChartCard>
        <ChartCard title="Health by company" info="Needs the company entity on each item (schema proposal)."><NeedsSchema what="Company entity on each item" /></ChartCard>
        <ChartCard title="Repair rate, by company" info="Needs the company entity on each item (schema proposal)."><NeedsSchema what="Company entity on each item" /></ChartCard>
        <ChartCard title="Repairs by problem" info="Needs a problem category on repairs (schema proposal)."><NeedsSchema what="Problem category on repairs" /></ChartCard>
        <ChartCard title="Right laptop for the job" info="Needs the role-to-laptop table (schema proposal, question 5)."><NeedsSchema what="Laptop tiers by role" /></ChartCard>
      </div>

      <Sec title="Configuration" right="what kind of each item we have" />
      <ChartCard title="Common configurations" info="Items grouped by brand / model and the written specification. Structured specs (CPU, RAM, storage) need the schema change." right={<span className={cx('sub')}>Top 15</span>}>
        {data.configurations.length ? <Table head={['Type', 'Configuration', 'Items']} num={[2]} rows={data.configurations.map((c) => [c.type, c.config, c.count])} /> : nothing(100)}
      </ChartCard>

      <Sec title="Lifecycle" right={`what came in and what left · moves: ${rng}`} />
      <div className={cx('g2')}>
        <ChartCard title="Came in and left, by year" info="Items bought or rented each year (date bought, else the date registered), and items that left (returned to the vendor or scrapped)." right={<Legend items={[['Bought', C.inUse], ['Rented', C.spare], ['Left the company', C.leavers]]} />}>
          {L.byYear.length ? <Columns label="Came in and left, by year" cols={L.byYear.map((y) => ({ key: y.year, label: y.year, values: [y.bought, y.rented, y.left] }))} series={[{ name: 'Bought', color: C.inUse }, { name: 'Rented', color: C.spare }, { name: 'Left the company', color: C.leavers }]} /> : nothing()}
          <HiddenTable caption="Came in and left, by year" head={['Year', 'Bought', 'Rented', 'Left']} rows={L.byYear.map((y) => [y.year, y.bought, y.rented, y.left])} />
        </ChartCard>
        <ChartCard title="Why items left" info="From the item's status. Sold, lost and other reasons need the retire-with-reason fields (schema proposal)." right={<span className={cx('sub')}>Items</span>}>
          {L.whyLeft.length ? <StackRows label="Why items left" rows={L.whyLeft.map((w) => ({ key: w.reason, name: w.reason, parts: [{ v: w.count, color: C.leavers, name: 'items' }] }))} /> : <Empty text="No item has left" h={120} />}
        </ChartCard>
      </div>
      <ChartCard className={cx('mt')} title="Given out and returned by month" info="Items given to someone and items returned, each month in the dates picked." right={<Legend items={[['Given out', C.inUse], ['Returned', C.spare]]} />}>
        {anyMoves ? <Columns label="Given out and returned by month" cols={L.movesByMonth.map((m) => ({ key: m.month, label: m.label, values: [m.given, m.returned] }))} series={[{ name: 'Given out', color: C.inUse }, { name: 'Returned', color: C.spare }]} /> : <Empty text="No movements in these dates" h={150} />}
        <HiddenTable caption="Given out and returned by month" head={['Month', 'Given out', 'Returned']} rows={L.movesByMonth.map((m) => [m.label, m.given, m.returned])} />
      </ChartCard>

      <Sec title="Money" right="owned and rented · stock today" />
      <div className={cx('g2')}>
        <ChartCard title="Value by category" info="What we paid for owned items, and a year of rent for rented items, by type." right={<Legend items={[['Bought value', C.inUse], ['Rent a year', C.spare]]} />}>
          {M.valueByType.length ? <Table head={['Type', 'Bought value', 'Rent a year']} num={[1, 2]} rows={M.valueByType.map((v) => [v.type, inr(v.bought), inr(v.rentYear)])} /> : nothing()}
        </ChartCard>
        <ChartCard title="Rent by month" info="Rent recorded for each of the last 12 months up to the end of the dates picked." right={<span className={cx('sub')}>₹</span>}>
          {anyRent ? <Columns label="Rent by month" format={inr} cols={M.rentByMonth.map((m) => ({ key: m.month, label: m.label, values: [m.amount] }))} series={[{ name: 'Rent', color: C.spare }]} /> : <Empty text="No rent recorded" h={150} />}
        </ChartCard>
        <ChartCard title="Rent vs buying" info="Rented items and a year of their rent, next to owned items and what we paid." right={<span className={cx('sub')}>Today</span>}>
          <Table head={['', 'Items', 'Money']} num={[1, 2]} rows={[['Rented', M.rentVsBuy.rented.items, `${inrShort(M.rentVsBuy.rented.rentYear)} a year`], ['Owned', M.rentVsBuy.owned.items, `${inrShort(M.rentVsBuy.owned.value)} paid`]]} />
        </ChartCard>
        <ChartCard title="By vendor" info="Items bought and rented from each vendor (names merged ignoring case)." right={<Legend items={[['Bought', C.inUse], ['Rented', C.spare]]} />}>
          {M.byVendor.length ? <StackRows label="By vendor" rows={M.byVendor.map((v) => ({ key: v.vendor, name: v.vendor, parts: [{ v: v.bought, color: C.inUse, name: 'Bought' }, { v: v.rented, color: C.spare, name: 'Rented' }] }))} /> : nothing()}
        </ChartCard>
      </div>
      <ChartCard className={cx('mt')} title="Handled by admin" info="Items given out, taken back and repairs logged by each person, from the Inventory audit trail, in the dates picked." right={<span className={cx('sub')}>{rng}</span>}>
        {data.handledByAdmin.length ? <Table head={['Who', 'Given out', 'Taken back', 'Repairs logged']} num={[1, 2, 3]} rows={data.handledByAdmin.map((h) => [h.actor, h.given, h.taken, h.repairs])} /> : <Empty text="Nothing recorded in these dates" h={100} />}
      </ChartCard>

      <Sec title="Records" right="how complete our data is" />
      <ChartCard title="Asset data completeness" info="Share of today's items with each detail filled in." right={<span className={cx('sub')}>Filled · of all items</span>}>
        <StackRows
          label="Asset data completeness"
          unit="items"
          rows={data.completeness.map((c) => ({ key: c.field, name: `${c.label} (${c.total ? Math.round((c.filled / c.total) * 100) : 0}%)`, parts: [{ v: c.filled, color: C.inUse, name: 'Filled' }, { v: c.total - c.filled, color: 'var(--line2)', name: 'Missing' }] }))}
        />
      </ChartCard>
    </div>
  );
}
