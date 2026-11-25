/**
 * Regression for the Ajay/Gunjan reactivation: a CLOSED attendance profile keeps the inactive interval out of the nightly
 * unreported-absence job, while the legacy OPEN-ENDED profile would let that job charge the whole gap as LWP.
 *
 * Real UnreportedAbsenceService and real LeaveWorkingDayService (the real "is this date covered by a profile" rule); only the
 * profile timeline, the business calendar and the database are replaced. Nothing here touches a real row or runs the nightly job.
 */
import { ConfigService } from '@nestjs/config';
import { TVAService } from '../../src/common/services/tva.service';
import { UnreportedAbsenceService } from '../../src/modules/platform/attendance/absence/unreported-absence.service';
import { LeaveWorkingDayService } from '../../src/modules/operations/leave/leave-working-day.service';

const tva = new TVAService(new ConfigService({}));
const TODAY = tva.companyBusinessDate();
const addDays = (day: string, n: number) => { const d = new Date(`${day}T12:00:00.000Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const isWeekend = (day: string) => [0, 6].includes(new Date(`${day}T12:00:00.000Z`).getUTCDay());

interface Profile { effectiveFrom: string; effectiveTo: string | null }

/** The profile rule the real timeline applies: a date is covered when effectiveFrom <= date <= effectiveTo (or open-ended). */
function build(profiles: Profile[]) {
  const timeline: any = {
    resolveEmployeeOn: jest.fn(async (_userId: string, day: string) => {
      const covering = profiles.find((p) => p.effectiveFrom <= day && (p.effectiveTo === null || p.effectiveTo >= day));
      return { profile: covering ? { assignedHolidayCalendarId: 'h1', assignedWeeklyOffPolicyId: 'w1' } : null };
    }),
  };
  const calendar: any = {
    resolveBusinessDay: jest.fn(async (day: string) => ({
      resolution: { holidayCalendar: 'OK', weeklyOffPolicy: 'OK' }, sources: { holidayCalendarId: 'h1' },
      weeklyOff: { policyId: 'w1', isWeeklyOff: isWeekend(day) }, expectedCompanyWorkingDay: !isWeekend(day),
      holiday: { isHoliday: false, name: null }, override: null,
    })),
  };
  const workingDays = new LeaveWorkingDayService(tva, timeline, calendar);

  const decisions: Array<{ businessDate: string; outcome: string }> = [];
  const tx: any = {
    $executeRaw: jest.fn(async () => 0),
    unreportedAbsenceDecision: {
      findUnique: jest.fn(async () => null),
      create: jest.fn(async ({ data }: any) => { decisions.push({ businessDate: data.businessDate.toISOString().slice(0, 10), outcome: data.outcome }); return data; }),
    },
    dailyAttendance: { findUnique: jest.fn(async () => null) },
    attendanceMonthClose: { findUnique: jest.fn(async () => null) },
  };
  const prisma: any = {
    attendancePunchEvidence: { findMany: jest.fn(async () => []) }, // no punches in the window
    workSession: { findMany: jest.fn(async () => []) },
    leaveRequest: { findMany: jest.fn(async () => []) },
    absenceReport: { findMany: jest.fn(async () => []) },
    $transaction: jest.fn(async (fn: any) => fn(tx)),
  };
  const evaluator: any = { evaluateAndPersist: jest.fn(async () => undefined) };
  const eventLogger: any = { log: jest.fn(async () => undefined) };
  const service = new UnreportedAbsenceService(prisma, tva, {} as any, eventLogger, evaluator, workingDays);
  return { service, decisions, timeline };
}

describe('unreported-absence job vs the attendance profile state left by the reactivation runner', () => {
  it('EXPOSURE (why the runner insists on a choice): a legacy open-ended profile lets the job charge the inactive gap', async () => {
    const { service, decisions } = build([{ effectiveFrom: addDays(TODAY, -90), effectiveTo: null }]);
    const result = await service.applyForUser('u1');
    expect(result.applied.length).toBeGreaterThan(0);
    expect(decisions.every((d) => d.outcome === 'APPLIED')).toBe(true);
    expect(decisions.some((d) => d.businessDate > addDays(TODAY, -40))).toBe(true); // recent "inactive" days are charged
  });

  it('after --close-attendance-at-deactivation (old profile closed on the deactivation day, fresh one from today) the inactive interval produces NO decisions', async () => {
    const closeDay = addDays(TODAY, -60); // deactivated long enough ago that the whole 45-day lookback is the inactive gap
    const { service, decisions } = build([
      { effectiveFrom: addDays(TODAY, -120), effectiveTo: closeDay },
      { effectiveFrom: TODAY, effectiveTo: null },
    ]);
    const result = await service.applyForUser('u1');
    expect(result).toMatchObject({ applied: [], skippedSettled: [], calendarUnresolved: false });
    expect(decisions).toEqual([]);
  });

  it('with a closure inside the lookback window, no decision falls after the deactivation day (the gap) and none on or after today', async () => {
    const closeDay = addDays(TODAY, -30);
    const { service, decisions } = build([
      { effectiveFrom: addDays(TODAY, -120), effectiveTo: closeDay },
      { effectiveFrom: TODAY, effectiveTo: null },
    ]);
    await service.applyForUser('u1');
    for (const d of decisions) {
      expect(d.businessDate <= closeDay).toBe(true); // only days the person was actually active and unreported
      expect(d.businessDate < TODAY).toBe(true);
    }
    expect(decisions.filter((d) => d.businessDate > closeDay)).toEqual([]);
  });

  it('the gap days resolve to "no profile for date", which breaks absence runs instead of being treated as covered', async () => {
    const closeDay = addDays(TODAY, -60);
    const { service, timeline } = build([{ effectiveFrom: addDays(TODAY, -120), effectiveTo: closeDay }, { effectiveFrom: TODAY, effectiveTo: null }]);
    const { facts, calendarUnresolved } = await service.factsFor('u1', addDays(TODAY, -45), addDays(TODAY, -1));
    expect(calendarUnresolved).toBe(false);
    expect(facts.length).toBeGreaterThan(0);
    expect(facts.every((f) => f.covered === false)).toBe(true);
    expect(timeline.resolveEmployeeOn).toHaveBeenCalled();
  });

  it('the new profile starting today is not evaluated yet: the job only considers completed days', async () => {
    const { service, decisions } = build([{ effectiveFrom: addDays(TODAY, -120), effectiveTo: addDays(TODAY, -60) }, { effectiveFrom: TODAY, effectiveTo: null }]);
    await service.applyForUser('u1');
    expect(decisions.some((d) => d.businessDate >= TODAY)).toBe(false);
  });

  it('is idempotent: a decision that already exists is found, not written again', async () => {
    const built = build([{ effectiveFrom: addDays(TODAY, -90), effectiveTo: null }]);
    const first = await built.service.applyForUser('u1');
    expect(first.applied.length).toBeGreaterThan(0);
    // (the unique index makes a repeat find the row; the fake simulates it by returning one)
    (built.service as any).prisma.$transaction = jest.fn(async (fn: any) => fn({
      $executeRaw: jest.fn(async () => 0),
      unreportedAbsenceDecision: { findUnique: jest.fn(async () => ({ id: 'existing' })), create: jest.fn() },
      dailyAttendance: { findUnique: jest.fn() }, attendanceMonthClose: { findUnique: jest.fn() },
    }));
    const second = await built.service.applyForUser('u1');
    expect(second.applied).toEqual([]);
    expect(second.alreadyDecided).toBeGreaterThan(0);
  });
});
