/**
 * Team -> Today line-up (team-today.build.ts): pure, so the rules are checked
 * here without a database. The numbers themselves belong to HR Attendance,
 * Workday and Tickets and are reconciled in test/integration-pg/wp4-team-today.int-spec.ts.
 */
import { buildTeamToday, isNoWorkday, reasonsOf, TEAM_OVERDUE_LEVEL, type TeamTodayInput } from '../../src/modules/platform/work-analytics/team/team-today.build';

const ACTIVE = { state: 'available', total: 2, working: 1, inMeeting: 1, onBreakOrCall: 0, idle: 0 };

function input(over: Partial<TeamTodayInput> = {}): TeamTodayInput {
  return {
    date: '2026-11-20',
    members: [
      { id: 'b', name: 'Blake Sample', department: 'Alpha', isTeamLead: false },
      { id: 'a', name: 'Avery Sample', department: 'Alpha', isTeamLead: true },
    ],
    register: {
      processed: true,
      tiles: [
        { key: 'all', count: 2 },
        { key: 'in', count: 1 },
        { key: 'lt', count: 0 },
        { key: 'lv', count: 1 },
      ],
      rows: [
        { personId: 'a', name: 'Avery Sample', status: 'in', firstIn: '09:30' },
        { personId: 'b', name: 'Blake Sample', status: 'lv', firstIn: null },
      ],
    } as any,
    workday: { kpis: { activeNow: ACTIVE } as any, rows: [{ userId: 'a', now: 'WORKING' } as any] },
    tickets: {
      kpis: { overdueNow: { total: 3, people: 1 }, waitingForReview: { total: 1, overTwoDays: 0, oldestDays: 1 } } as any,
      rows: [{ userId: 'a', openNow: 4, overdue: 3, waitingForReview: 0 } as any],
      attention: [],
    },
    ticketOwner: new Map(),
    nextLeave: new Map([['b', { from: '2026-11-20', to: '2026-11-21' }]]),
    ...over,
  };
}

describe('Team -> Today line-up', () => {
  it('copies the owners’ numbers, never recounts them', () => {
    const d = buildTeamToday(input());
    expect(d.kpis.inToday).toEqual({ present: 1, late: 0, expected: 1 });
    expect(d.kpis.onLeave).toEqual({ total: 1, names: ['Blake Sample'] });
    expect(d.kpis.activeWorkdays).toEqual({ total: 2, working: 1, inMeeting: 1, onBreakOrCall: 0, idle: 0 });
    expect(d.kpis.overdue).toEqual({ total: 3, people: 1 });
    expect(d.kpis.members).toEqual({ total: 2, departments: 1, department: 'Alpha' });
    expect(d.kpis.myTicketDecisions).toBeNull();
    expect(d.kpis.myOtherApprovals).toBeNull();
  });

  it('rows A to Z; missing numbers from Tickets are 0 tickets, missing attendance is "not recorded" (null)', () => {
    const d = buildTeamToday(input({ register: { processed: false, tiles: [], rows: [] } as any }));
    expect(d.rows.map((r) => r.name)).toEqual(['Avery Sample', 'Blake Sample']);
    expect(d.rows[1]).toMatchObject({ attendance: null, workdayNow: null, open: 0, overdue: 0, nextLeave: { from: '2026-11-20', to: '2026-11-21' } });
    expect(d.kpis.inToday).toBeNull();
    expect(d.kpis.onLeave).toBeNull();
  });

  it('HR Attendance switched off: attendance off, no attendance reasons, the rest unchanged', () => {
    const d = buildTeamToday(input({ register: null }));
    expect(d.attendanceOn).toBe(false);
    expect(d.kpis.inToday).toBeNull();
    expect(d.kpis.onLeave).toBeNull();
    expect(d.rows.map((r) => [r.attendance, r.reasons])).toEqual([[null, ['overdue']], [null, []]]);
    expect(d.kpis.overdue).toEqual({ total: 3, people: 1 });
  });

  it('review over two days is no reason for "oldest" when none waits that long', () => {
    expect(buildTeamToday(input()).kpis.reviewOverTwoDays).toEqual({ total: 0, oldestDays: null });
  });

  it('reasons: not in yet, no workday, Tickets’ own overdue level, review over two days', () => {
    const base = { userId: 'x', name: 'X', department: null, isTeamLead: false, firstIn: null, open: 0, waitingForReview: 0, nextLeave: null };
    // Owner, 15 Dec: no record (attendance mode off) or a day still being checked is "Attendance not recorded", never "Not in yet".
    expect(reasonsOf({ ...base, attendance: null, workdayNow: null, overdue: 0, reviewOverTwoDays: 0 })).toEqual([]);
    expect(reasonsOf({ ...base, attendance: 'chk', workdayNow: null, overdue: 0, reviewOverTwoDays: 0 })).toEqual([]);
    expect(reasonsOf({ ...base, attendance: 'ab', workdayNow: null, overdue: 0, reviewOverTwoDays: 0 })).toEqual(['notInYet']);
    expect(reasonsOf({ ...base, attendance: 'lt', workdayNow: 'NO_WORKDAY_TODAY', overdue: TEAM_OVERDUE_LEVEL, reviewOverTwoDays: 1 })).toEqual(['noWorkday', 'overdue', 'reviewOverTwoDays']);
    expect(reasonsOf({ ...base, attendance: 'in', workdayNow: 'WORKING', overdue: TEAM_OVERDUE_LEVEL - 1, reviewOverTwoDays: 0 })).toEqual([]);
    expect(reasonsOf({ ...base, attendance: 'lv', workdayNow: null, overdue: 0, reviewOverTwoDays: 0 })).toEqual([]);
    expect(isNoWorkday({ attendance: 'off', workdayNow: null })).toBe(false);
  });

  it('attention: overdue and late reviews only, by the owner of the work, oldest first', () => {
    const ref = (id: string) => ({ id, number: `TK-${id}`, title: `Work ${id}`, workType: null });
    const d = buildTeamToday(
      input({
        tickets: {
          ...input().tickets,
          attention: [
            { kind: 'overdue', ticket: ref('1'), person: 'Avery Sample', department: 'Alpha', daysLate: 2 },
            { kind: 'review', ticket: ref('2'), person: 'Avery Sample', department: 'Alpha', doneBy: 'Blake Sample', waitingDays: 5 },
            { kind: 'longTimer', ticket: ref('3'), person: 'Avery Sample', department: 'Alpha', timerHours: 11 },
            { kind: 'noTicketWork', ticket: null, person: 'Blake Sample', department: 'Alpha' },
          ],
        },
        ticketOwner: new Map([['1', 'a'], ['2', 'b']]),
      }),
    );
    expect(d.attention).toEqual([
      { kind: 'review', ticketId: '2', number: 'TK-2', title: 'Work 2', person: 'Blake Sample', isTeamLead: false, days: 5, reviewer: 'Avery Sample' },
      { kind: 'overdue', ticketId: '1', number: 'TK-1', title: 'Work 1', person: 'Avery Sample', isTeamLead: true, days: 2, reviewer: null },
    ]);
    expect(d.rows.find((r) => r.userId === 'b')!.reviewOverTwoDays).toBe(1);
  });
});
