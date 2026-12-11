'use client';

// The eight Team KPI cards in three groups (Team availability, Work today,
// Waiting for me), as in the owner's design. Every number comes from the
// server, which copies it from the service that owns it. While loading, or
// when a number cannot be read, the card shows "—", never 0. The two
// "Waiting for me" cards are not built yet: "—" with "Coming soon".
import { tipText } from '@/components/hr-management/people/people-ui';
import { IN } from '../tickets/tickets-query';
import { Count, KpiGroup } from '../tickets/tickets-ui';
import type { TeamTodayKpis } from './team-types';
import { KpiCard, Now, tm } from './team-ui';

const SOON = 'Coming soon';

function Bar({ parts }: { parts: Array<[number, string]> }) {
  const total = parts.reduce((s, [v]) => s + v, 0) || 1;
  return <div className={tm('sbar')}>{parts.map(([v, c], i) => <i key={i} style={{ width: `${(v / total) * 100}%`, background: c }} />)}</div>;
}

const Clock = () => (
  <svg className={tm('clk')} viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path className={tm('hand')} d="M12 12V7" />
    <path d="M12 12h3.5" />
  </svg>
);

export function TeamKpis({ kpis, scope, attendanceOn = true }: { kpis: TeamTodayKpis | undefined; scope: 'COMPANY' | 'TEAM' | undefined; attendanceOn?: boolean }) {
  const k = kpis;
  const sub = (node: React.ReactNode) => (k ? node : '');
  const m = k?.members;
  const it = k?.inToday;
  const lv = k?.onLeave;
  const aw = k?.activeWorkdays;
  const od = k?.overdue;
  const r2 = k?.reviewOverTwoDays;
  const whose = scope === 'TEAM' ? 'your team' : 'admin view';
  const noAttendance = attendanceOn ? 'Not recorded yet today' : 'Attendance is switched off';

  return (
    <section className={`${tm('kpis', 'kg')} ${tm('tkg', 'wdk')}`} aria-label="Key numbers">
      <KpiGroup title="Team availability" d={0}>
        <KpiCard
          label={<Now label="Team members" />}
          tip={tipText('Team members', 'People in your team today. Managers and team leads see the people below them; admins and HR see the company, or the department picked in the top bar.')}
          value={<Count value={m?.total} format={IN} />}
          sub={sub(m && (m.departments === 1 ? `${m.department} · ${whose}` : <><b>{m.departments}</b> departments · {whose}</>))}
        />
        <KpiCard
          label={<Now label="In today" />}
          tip={tipText('In today', <>People marked in today by attendance, out of those expected. Read from the stored attendance status (In · Late · On leave · No-show · Missing punch-out · Off · Checking), the same one HR Management → Attendance shows. The late rule is the attendance policy’s.<br />Bar: on time · late.</>)}
          value={<Count value={it?.present} format={IN} />}
          viz={it && <Bar parts={[[it.present - it.late, 'var(--s2)'], [it.late, 'var(--s4)'], [Math.max(0, it.expected - it.present), '#E3EEE8']]} />}
          sub={sub(it ? <>of <b>{it.expected}</b> expected · <b>{it.late}</b> late</> : noAttendance)}
        />
        <KpiCard
          label={<Now label="On leave" />}
          tip={tipText('On leave', 'People on leave today. Comes from HR Management → Attendance.')}
          value={<Count value={lv?.total} format={IN} />}
          sub={sub(lv ? (lv.total ? lv.names.join(', ') + (lv.total > 2 ? ` and ${lv.total - 2} more` : '') : 'No one today') : noAttendance)}
        />
      </KpiGroup>

      <KpiGroup title="Work today" d={1}>
        <KpiCard
          label={<Now label="Active workdays" />}
          tip={tipText('Active workdays', <>People whose workday has started and not ended. Comes from Workday.<br />Bar: working · in a meeting · on a break or call · idle.</>)}
          value={<Count value={aw?.total} format={IN} />}
          viz={aw && <Bar parts={[[aw.working, 'var(--s2)'], [aw.inMeeting, 'var(--s1)'], [aw.onBreakOrCall, 'var(--s5)'], [aw.idle, 'var(--s6)']]} />}
          sub={sub(aw && <>Working <b>{aw.working}</b> · meeting <b>{aw.inMeeting}</b> · break <b>{aw.onBreakOrCall}</b>{aw.idle > 0 && <> · idle <b>{aw.idle}</b></>}</>)}
        />
        <KpiCard
          label={<Now label="Overdue work" />}
          tip={tipText('Overdue work', 'Open tickets of your team whose due date has passed. Comes from Tickets.')}
          value={<Count value={od?.total} format={IN} />}
          sub={sub(od && <><b>{od.people}</b> people</>)}
        />
        <KpiCard
          label={<Now label="Review over 2 days" />}
          tip={tipText('Review over 2 days', 'Tickets of your team waiting for review for more than 48 hours. Comes from Tickets. Red when there is any.')}
          value={<Count value={r2?.total} format={IN} />}
          viz={<Clock />}
          bad={!!r2 && r2.total > 0}
          sub={sub(r2 && (r2.total ? <>oldest <b>{r2.oldestDays} days</b></> : 'None waiting that long'))}
        />
      </KpiGroup>

      <KpiGroup title="Waiting for me" d={2}>
        <KpiCard
          label={<Now label="My ticket decisions" />}
          tip={tipText('My ticket decisions', 'Tickets waiting for you: reviews of finished work, and sign-offs on newly raised tickets where you are the named approver. Coming soon.')}
          value="—"
          sub={SOON}
        />
        <KpiCard
          label={<Now label="My other approvals" />}
          tip={tipText('My other approvals', 'Leave requests, attendance corrections and asset requests (manager step) waiting for your decision. Coming soon.')}
          value="—"
          sub={SOON}
        />
      </KpiGroup>
    </section>
  );
}
