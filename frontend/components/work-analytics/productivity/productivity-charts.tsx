'use client';

// Work coverage: a port of the owner's design (its colsT and hb charts, reused
// from Tickets). Every row is added up on the server in minutes; the browser
// only rounds to whole hours or percent for the bar labels and draws.
import { ChartCard, Legend } from '@/components/hr-management/people/people-charts';
import p from '@/components/hr-management/people/people.module.css';
import { rangeLabel } from '@/components/hr-management/people/people-range';
import { IN, axisMonth, longMonth } from '../tickets/tickets-query';
import { Empty, Sec } from '../tickets/tickets-ui';
import { ColsT, Hb } from '../tickets/tickets-charts';
import type { ProductivityCoverageData, ProductivityFilters } from './productivity-types';
import { pct } from './productivity-query';
import { px } from './productivity-ui';

/** Whole hours for a bar. */
const H = (minutes: number) => Math.round(minutes / 60);

export function ProductivityCoverage({ data, filters }: { data: ProductivityCoverageData; filters: ProductivityFilters }) {
  const c = data.charts;
  const months = c.months.map((m) => m.month);
  const labels = months.map((m, i) => axisMonth(m, i === 0));
  const titles = months.map(longMonth);
  const prov = c.months.findIndex((m) => m.partial);
  const right = rangeLabel(months[0] ?? filters.from, filters.to);
  const none = months.length === 0 || data.kpis.comparableHours.minutes == null;
  const empty = <Empty h={200} />;

  return (
    <div>
      <Sec title="Work coverage" right={right} />
      <div className={px('g2')}>
        <ChartCard
          title="Comparable and matched hours by month"
          info="Comparable work hours and the part matched by a ticket timer, each month. Faded bars = month not over."
          right={<Legend items={[['Comparable work', 'var(--s5)'], ['Matched by tickets', 'var(--s1)']]} />}
        >
          {none ? empty : (
            <ColsT
              label="Comparable and matched hours by month"
              labels={labels}
              titles={titles}
              series={[c.months.map((m) => H(m.comparableMinutes)), c.months.map((m) => H(m.matchedMinutes))]}
              colors={['var(--s5)', 'var(--s1)']}
              names={['comparable work hours', 'matched ticket hours']}
              fmt={IN}
              prov={prov}
            />
          )}
        </ChartCard>
        <ChartCard
          title="Coverage by department"
          info="Each department’s comparable work hours split into matched and unmatched, with its coverage."
          right={<Legend items={[['Matched', 'var(--s1)'], ['Unmatched', 'var(--s5)']]} />}
        >
          {none || c.departments.length === 0 ? empty : (
            <Hb
              label="Coverage by department"
              rows={c.departments.map((d) => [d.department, [H(d.matchedMinutes), H(Math.max(0, d.comparableMinutes - d.matchedMinutes))]])}
              colors={['var(--s1)', 'var(--s5)']}
              names={['matched hours', 'unmatched hours']}
              fmt={IN}
              right={c.departments.map((d) => `· ${pct(d.coverage.value)} covered`)}
            />
          )}
        </ChartCard>
      </div>
      <div className={px('g2', 'mt')}>
        <ChartCard title="Work coverage by month" info="Matched ticket hours ÷ comparable work hours, each month." right={<span className={px('sub')}>%</span>}>
          {none ? empty : (
            <ColsT
              label="Work coverage by month"
              labels={labels}
              titles={titles}
              series={[c.months.map((m) => (m.coverage.value == null ? null : Math.round(m.coverage.value)))]}
              colors={['var(--s2)']}
              names={['work coverage']}
              fmt={(v) => `${v}%`}
              stack
              prov={prov}
            />
          )}
        </ChartCard>
        <ChartCard title="Days with no ticket work by month" info="Comparable days with a workday and no ticket timer, each month." right={<span className={px('sub')}>Days</span>}>
          {none ? empty : (
            <ColsT
              label="Days with no ticket work by month"
              labels={labels}
              titles={titles}
              series={[c.months.map((m) => m.daysNoTicketWork)]}
              colors={['var(--s4)']}
              names={['days with no ticket work']}
              fmt={IN}
              stack
              prov={prov}
            />
          )}
        </ChartCard>
      </div>

      <Sec title="Can we trust the data" right={right} />
      <div className={px('g2')}>
        <ChartCard
          title="Days compared and left out"
          info="Workdays each month that could be compared, and those left out of coverage."
          right={<Legend items={[['Compared', 'var(--s2)'], ['Left out', 'var(--s4)']]} />}
        >
          {none ? empty : (
            <ColsT
              label="Days compared and left out"
              labels={labels}
              titles={titles}
              series={[c.months.map((m) => m.daysCompared), c.months.map((m) => m.daysLeftOut)]}
              colors={['var(--s2)', 'var(--s4)']}
              names={['days compared', 'days left out']}
              fmt={IN}
              stack
              prov={prov}
            />
          )}
        </ChartCard>
        <ChartCard title="Timer overlap by month" info="Extra hours from two timers of one person running together, each month." right={<span className={px('sub')}>Hours</span>}>
          {none ? empty : (
            <ColsT
              label="Timer overlap by month"
              labels={labels}
              titles={titles}
              series={[c.months.map((m) => H(m.overlapMinutes))]}
              colors={['var(--s3)']}
              names={['hours of timer overlap']}
              fmt={IN}
              stack
              prov={prov}
            />
          )}
        </ChartCard>
      </div>

      <Sec title="Not shown on purpose" right="these would mislead with today’s data" />
      <section className={p.card}>
        <div className={p.ch}>
          <h3>What this page will not show</h3>
          <span className={px('sub')}>Owner rule</span>
        </div>
        <div className={px('nry', 'n3')}>
          <div><b>Productivity or efficiency scores</b><span>Outputs have no quantity yet, so any score would be made up</span></div>
          <div><b>Tickets per hour, hours per output</b><span>One ticket can hold several pieces of work</span></div>
          <div><b>Rankings of people</b><span>People are always listed A to Z</span></div>
        </div>
      </section>
    </div>
  );
}
