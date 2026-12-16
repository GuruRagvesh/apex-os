'use client';

// Workday overview: a port of the owner's design (its colsT and hb charts,
// reused from Tickets). Every row is added up on the server; the browser only
// rounds for the bar labels and draws.
import { ChartCard, Legend } from '@/components/hr-management/people/people-charts';
import p from '@/components/hr-management/people/people.module.css';
import { rangeLabel } from '@/components/hr-management/people/people-range';
import { HRS, IN, axisMonth, hr, longMonth } from '../tickets/tickets-query';
import { Empty, Sec } from '../tickets/tickets-ui';
import { ColsT, Hb } from '../tickets/tickets-charts';
import type { NotRecorded, WorkdayFilters, WorkdayOverviewData } from './workday-types';
import { grp, hm, weekdaysShown } from './workday-query';
import { wx } from './workday-ui';

/** Hours for a bar (one decimal under 10 h); null stays null (no bar, "—" in the tooltip). */
const H = (v: number | null) => (v == null ? null : hr(v));

/** The design's wording of what is not recorded yet, by the server's key. */
const NOT_RECORDED: Record<NotRecorded['key'], [string, string]> = {
  idleMinutes: ['Idle time', 'Only the live “Idle” state exists. Idle minutes are not stored, so there is no idle card or chart'],
  workFromHome: ['Work from home', 'Not recorded anywhere in Apex'],
  autoCloseConfirmation: ['Confirming an auto-closed workday', 'There is no confirm step, so auto-closed hours stay apart'],
};

export function WorkdayOverview({ data, filters }: { data: WorkdayOverviewData; filters: WorkdayFilters }) {
  const c = data.charts;
  const months = c.hoursByMonth.map((m) => m.month);
  const labels = months.map((m, i) => axisMonth(m, i === 0));
  const titles = months.map(longMonth);
  const prov = c.hoursByMonth.findIndex((m) => m.partial);
  const right = rangeLabel(months[0] ?? filters.from, filters.to);
  const none = months.length === 0 || data.kpis.workdaysRecorded.count == null;
  const week = weekdaysShown(c.averageByWeekday);
  const empty = <Empty h={200} />;

  return (
    <div>
      <Sec title="Recorded time" right={right} />
      <div className={wx('g2')}>
        <ChartCard
          title="Recorded hours by month"
          info="Workday hours each month, with the hours kept apart drawn on top: auto-closed workdays, and workdays that need review. Faded bar = month not over."
          right={<Legend items={[['Workday hours', 'var(--s2)'], ['Auto-closed, kept apart', 'var(--s4)'], ['Needs review, kept apart', 'var(--s6)']]} />}
        >
          {none ? empty : (
            <ColsT
              label="Recorded hours by month"
              labels={labels}
              titles={titles}
              series={[c.hoursByMonth.map((m) => H(m.hours)), c.hoursByMonth.map((m) => H(m.autoClosedHours)), c.hoursByMonth.map((m) => H(m.reviewHours))]}
              colors={['var(--s2)', 'var(--s4)', 'var(--s6)']}
              names={['workday hours', 'auto-closed, kept apart', 'needs review, kept apart']}
              fmt={HRS}
              stack
              prov={prov}
            />
          )}
        </ChartCard>
        <ChartCard
          title="How recorded time is split"
          info="Each month split into work outside meetings, meetings, and breaks. The three never overlap. Auto-closed workdays and workdays that need review are left out."
          right={<Legend items={[['Work outside meetings', 'var(--s1)'], ['Meetings', 'var(--s3)'], ['Breaks and calls', 'var(--s5)']]} />}
        >
          {none ? empty : (
            <ColsT
              label="How recorded time is split"
              labels={labels}
              titles={titles}
              series={[c.timeSplit.map((m) => H(m.workOutsideMeetings)), c.timeSplit.map((m) => H(m.meetings)), c.timeSplit.map((m) => H(m.breaksAndCalls))]}
              colors={['var(--s1)', 'var(--s3)', 'var(--s5)']}
              names={['work outside meetings', 'meetings', 'breaks and calls']}
              fmt={HRS}
              stack
              prov={prov}
            />
          )}
        </ChartCard>
      </div>
      <div className={wx('g2', 'mt')}>
        <ChartCard
          title="Workday hours by department"
          info="Workday hours per department in the dates picked, with the average workday. Departments with fewer than 5 people in view are merged into Other departments."
          right={<span className={wx('sub')}>Hours · average workday</span>}
        >
          {none || c.hoursByDepartment.length === 0 ? empty : (
            <Hb
              label="Workday hours by department"
              rows={c.hoursByDepartment.map((d) => [d.department, [hr(d.hours)]])}
              colors={['var(--s2)']}
              names={['workday hours']}
              fmt={HRS}
              right={c.hoursByDepartment.map((d) => (d.averageWorkdayMinutes == null ? '' : `· ${hm(d.averageWorkdayMinutes)} a workday`))}
            />
          )}
        </ChartCard>
        <ChartCard title="Average workday by weekday" info="Average workday hours on each weekday in the dates picked." right={<span className={wx('sub')}>Hours a workday</span>}>
          {none ? empty : (
            <ColsT
              label="Average workday by weekday"
              labels={week.map((d) => d.weekday)}
              titles={week.map((d) => d.weekday)}
              series={[week.map((d) => (d.averageMinutes == null ? null : Math.round((d.averageMinutes / 60) * 10) / 10))]}
              colors={['var(--s3)']}
              names={['hours a workday']}
              fmt={grp}
              stack
            />
          )}
        </ChartCard>
      </div>

      <Sec title="Workdays" right={right} />
      <div className={wx('g2')}>
        <ChartCard
          title="Workdays by how they ended"
          info="Workdays each month: ended by the person, closed by the system, marked for review, or still open today. The four add up to workdays recorded."
          right={<Legend items={[['Ended by the person', 'var(--s2)'], ['Auto-closed', 'var(--s4)'], ['Needs review', 'var(--s6)'], ['Open today', 'var(--s5)']]} />}
        >
          {none ? empty : (
            <ColsT
              label="Workdays by how they ended"
              labels={labels}
              titles={titles}
              series={[c.endedByMonth.map((m) => m.endedByPerson), c.endedByMonth.map((m) => m.autoClosed), c.endedByMonth.map((m) => m.needsReview), c.endedByMonth.map((m) => m.stillOpenToday)]}
              colors={['var(--s2)', 'var(--s4)', 'var(--s6)', 'var(--s5)']}
              names={['ended by the person', 'auto-closed', 'needs review', 'still open today']}
              fmt={IN}
              stack
              prov={prov}
            />
          )}
        </ChartCard>
        <ChartCard title="When workdays start" info="Number of workdays that started in each half hour, in the dates picked." right={<span className={wx('sub')}>Workdays</span>}>
          {none ? empty : (
            <ColsT
              label="When workdays start"
              labels={c.startTimes.map((b) => b.bucket)}
              titles={c.startTimes.map((b) => b.bucket)}
              series={[c.startTimes.map((b) => b.workdays)]}
              colors={['var(--s5)']}
              names={['workdays started']}
              fmt={IN}
              stack
            />
          )}
        </ChartCard>
      </div>

      <Sec title="Not recorded yet" right="Apex does not store these today" />
      <section className={p.card}>
        <div className={p.ch}>
          <h3>What we can&apos;t show yet</h3>
          <span className={wx('sub')}>Shown when the data exists</span>
        </div>
        <div className={wx('nry', 'n3')}>
          {data.kpis.notRecorded.map((n) => {
            const [b, s] = NOT_RECORDED[n.key] ?? [n.label, n.reason];
            return <div key={n.key}><b>{b}</b><span>{s}</span></div>;
          })}
        </div>
      </section>
    </div>
  );
}
