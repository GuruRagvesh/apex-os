/**
 * Leave approved after the day was already stored as absent (owner, 28 Dec 2026).
 *
 * Real PostgreSQL, real leave module, real evaluator; only the sockets and the
 * notifications are replaced. Synthetic people only.
 */
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { CommonModule } from '../../src/common/common.module';
import { LeaveModule } from '../../src/modules/operations/leave/leave.module';
import { LeaveService } from '../../src/modules/operations/leave/leave.service';
import { NotificationEventService } from '../../src/modules/operations/notifications/notification-event.service';
import { EventsGateway } from '../../src/modules/platform/gateway/events.gateway';
import { AbsentDaysService } from '../../src/modules/platform/hr-analytics/absent-days/absent-days.service';
import { buildHarness, Harness, Seed, seedCompany } from './harness';

const at = (d: string) => new Date(`${d}T00:00:00.000Z`);
const FRI = '2026-08-14';

describe('approved leave updates days already stored as absent (PostgreSQL)', () => {
  let h: Harness;
  let mod: TestingModule;
  let leaves: LeaveService;
  let seed: Seed;
  let A: string;
  let B: string;

  beforeAll(async () => {
    h = await buildHarness();
    mod = await Test.createTestingModule({ imports: [ConfigModule.forRoot({ isGlobal: true }), CommonModule, LeaveModule] })
      .overrideProvider(EventsGateway).useValue({ emitLeaveStatusChanged: () => undefined })
      .overrideProvider(NotificationEventService).useValue({ sendNotification: async () => undefined })
      .compile();
    leaves = mod.get(LeaveService);
  });
  afterAll(async () => { await mod?.close(); await h?.close(); });
  beforeEach(async () => {
    seed = await seedCompany(h.prisma);
    A = seed.employees.A.id;
    B = seed.employees.B.id;
    await h.prisma.$executeRawUnsafe('TRUNCATE TABLE unreported_absence_decisions, absence_reports, absent_day_checks');
  });

  const request = (from = FRI, to = from, extra: Record<string, any> = {}) => h.prisma.leaveRequest.create({
    data: { userId: A, type: 'ANNUAL', status: 'PENDING', startDate: at(from), endDate: at(to), reason: 'Synthetic leave', ...extra } as any,
  });
  /** One approver, decided through the routed path. */
  const routed = async (leaveId: string) => {
    const snap = await h.prisma.routingSnapshot.create({ data: { id: `snap-${leaveId}`, workflow: 'LEAVE', entityType: 'LeaveRequest', entityId: leaveId, subjectUserId: A, resolvedApproverId: seed.actors.hr.id, tier: 'HR' } as any });
    await h.prisma.leaveRequest.update({ where: { id: leaveId }, data: { routingSnapshotId: snap.id } });
    return leaves.approve(leaveId, seed.actors.hr.id);
  };
  const legacy = (leaveId: string) => leaves.approve(leaveId, seed.actors.admin.id);
  const day = (userId = A, date = FRI) => h.prisma.dailyAttendance.findUnique({ where: { userId_date: { userId, date: at(date) } } }) as Promise<any>;
  const lock = (date = FRI) => h.prisma.dailyAttendance.updateMany({ where: { date: at(date) }, data: { locked: true, evaluationState: 'FINALIZED' } as any });
  const events = (action: string) => h.prisma.operationalEvent.findMany({ where: { action } });

  it('approved after the day was stored: absent becomes leave, for that person only, and is logged as a system change', async () => {
    await h.evaluator.evaluateAndPersist(A, FRI);
    await h.evaluator.evaluateAndPersist(B, FRI);
    expect((await day())!.status).toBe('ABSENT');
    const other = await day(B);

    const leave = await request();
    await routed(leave.id);

    expect(await day()).toMatchObject({ status: 'LEAVE', leaveRequestId: leave.id, lwpDeducted: 0, revision: 1 });
    expect(await day(B)).toEqual(other);
    const [event, ...rest] = await events('ATTENDANCE_OFFICIAL_REVISED');
    expect(rest).toHaveLength(0);
    expect(event).toMatchObject({ actorId: seed.actors.hr.id, actorContext: 'SYSTEM_LEAVE_APPROVAL', fromState: 'ABSENT', toState: 'LEAVE', metadata: { businessDate: FRI, leaveRequestId: leave.id } });
  });

  it('unpaid after three unreported days becomes leave too', async () => {
    await h.prisma.unreportedAbsenceDecision.create({ data: { id: 'a3-decision', userId: A, businessDate: at(FRI), runStartDate: at('2026-08-12'), runLength: 3, outcome: 'APPLIED' } as any });
    await h.evaluator.evaluateAndPersist(A, FRI);
    expect((await day())!.status).toBe('LWP');
    const leave = await request();
    await routed(leave.id);
    expect(await day()).toMatchObject({ status: 'LEAVE', leaveRequestId: leave.id, lwpDeducted: 0 });
  });

  it('approved after the 02:00 lock, month open: the day is revised through the correction path and stays locked', async () => {
    await h.evaluator.evaluateAndPersist(A, FRI);
    await lock();
    const leave = await request();
    await routed(leave.id);
    expect(await day()).toMatchObject({ status: 'LEAVE', leaveRequestId: leave.id, locked: true, revision: 1 });
    expect((await events('ATTENDANCE_OFFICIAL_REVISED'))[0].metadata).toMatchObject({ wasLocked: true });
    // Not one of the employee's own corrections: their monthly allowance is untouched.
    expect(await h.prisma.attendanceRegularization.count()).toBe(0);
  });

  it.each(['FINALIZED', 'SENT'])('month %s: nothing changes, locked or not, and the day is listed for HR', async (status) => {
    await h.evaluator.evaluateAndPersist(A, FRI);
    await h.evaluator.evaluateAndPersist(A, '2026-08-13');
    await lock();
    await h.prisma.attendanceMonthClose.create({ data: { month: '2026-08', status } as any });
    const before = [await day(), await day(A, '2026-08-13')];

    const leave = await request('2026-08-13', FRI);
    expect(await routed(leave.id)).toMatchObject({ status: 'APPROVED' });

    expect([await day(), await day(A, '2026-08-13')]).toEqual(before);
    expect(await events('ATTENDANCE_OFFICIAL_REVISED')).toHaveLength(0);
    expect((await events('ATTENDANCE_LEAVE_HR_REVIEW')).map((e: any) => e.metadata.reason)).toEqual(['MONTH_CLOSED', 'MONTH_CLOSED']);

    const list = new AbsentDaysService(
      h.prisma, { companyToday: () => '2026-12-28', financialYear: () => ({ startYear: 2026 }) } as any, { isHrOrAdmin: () => true } as any,
      { assertTab: async () => ({}) } as any, { userWhere: () => ({}) } as any, h.evaluator, {} as any, { getLeaveBalance: async () => null } as any,
    );
    const out = await list.list(seed.actors.hr);
    expect(out.open.map((r) => [r.userId, r.date, r.review])).toEqual([[A, FRI, true], [A, '2026-08-13', true]]);
    expect(out.open[0].blocked).toMatch(/closed/);
    // HR keeps one as recorded: it leaves the list, the day still untouched.
    await list.decide(seed.actors.hr, { items: [{ userId: A, date: FRI }], decision: 'ABSENT' });
    expect((await list.list(seed.actors.hr)).open.map((r) => r.date)).toEqual(['2026-08-13']);
    expect(await day()).toEqual(before[0]);
  });

  it('a leave across an open and a closed month: only the open month changes', async () => {
    await h.evaluator.evaluateAndPersist(A, '2026-07-31');
    await h.evaluator.evaluateAndPersist(A, '2026-08-03');
    await h.prisma.attendanceMonthClose.create({ data: { month: '2026-07', status: 'SENT' } as any });
    const leave = await request('2026-07-31', '2026-08-03');
    await routed(leave.id);
    expect((await day(A, '2026-07-31'))!.status).toBe('ABSENT');
    expect(await day(A, '2026-08-03')).toMatchObject({ status: 'LEAVE', leaveRequestId: leave.id });
  });

  it('legacy approval: the stage is COMPLETE, attendance accepts it and the day follows', async () => {
    await h.evaluator.evaluateAndPersist(A, FRI);
    const leave = await request();
    await legacy(leave.id);
    expect(await h.prisma.leaveRequest.findUnique({ where: { id: leave.id } })).toMatchObject({ status: 'APPROVED', approvalStage: 'COMPLETE' });
    expect(await day()).toMatchObject({ status: 'LEAVE', leaveDeducted: 1, leaveRequestId: leave.id });
  });

  it('half-day leave: an absent day becomes a half day on leave, waiting for its punches', async () => {
    await h.evaluator.evaluateAndPersist(A, FRI);
    const leave = await request(FRI, FRI, { isHalfDay: true, halfDaySession: 'FIRST_HALF', halfDayType: 'FIRST_HALF' });
    await legacy(leave.id);
    expect(await day()).toMatchObject({ status: 'HALF_DAY', leaveDeducted: 0.5, lwpDeducted: 0, leaveRequestId: leave.id, evaluationState: 'NEEDS_REVIEW' });
  });

  it('half-day leave on a day stored as an unplanned half day: the unpaid half becomes leave', async () => {
    for (const [type, t] of [['PUNCH_IN', '08:30'], ['PUNCH_OUT', '13:15']]) {
      await h.prisma.attendancePunchEvidence.create({ data: { userId: A, type, businessDate: at(FRI), serverOccurredAt: new Date(`${FRI}T${t}:00.000Z`), idempotencyKey: `a3-${type}` } as any });
    }
    await h.evaluator.evaluateAndPersist(A, FRI);
    expect(await day()).toMatchObject({ status: 'HALF_DAY', lwpDeducted: 0.5, leaveRequestId: null });
    const leave = await request(FRI, FRI, { isHalfDay: true, halfDaySession: 'FIRST_HALF', halfDayType: 'FIRST_HALF' });
    await legacy(leave.id);
    expect(await day()).toMatchObject({ status: 'HALF_DAY', leaveDeducted: 0.5, lwpDeducted: 0, leaveRequestId: leave.id });
  });

  it('a day with work on it, and a day not stored yet, are left alone', async () => {
    await h.prisma.dailyAttendance.create({ data: { userId: A, date: at(FRI), status: 'PRESENT', evaluationState: 'CALCULATED' } as any });
    const before = await day();
    const leave = await request('2026-08-13', FRI);
    await legacy(leave.id);
    expect(await day()).toEqual(before);
    expect(await day(A, '2026-08-13')).toBeNull();
  });
});
