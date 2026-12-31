/**
 * Absent days to check: which days are listed (after the last imported data
 * only), and HR's answers -- LEAVE adds an approved, settled leave and revises
 * the day; ABSENT is recorded and can be undone. Synthetic people, in-memory tables.
 */
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AbsentDaysService } from '../../src/modules/platform/hr-analytics/absent-days/absent-days.service';
import { absentDayText, cutOffFor, laterDay, nextDay } from '../../src/modules/platform/hr-analytics/absent-days/absent-days.rules';

const D = (d: string) => new Date(`${d}T00:00:00.000Z`);
const HR = { id: 'h1', name: 'Test HR', role: 'EMPLOYEE', isHR: true };
const ADMIN = { id: 'a1', name: 'Test Admin', role: 'SUPER_ADMIN' };
const LEAD = { id: 'l1', name: 'Test Lead', role: 'EMPLOYEE' };

function rig(opts: { days?: any[]; balances?: any[]; imports?: any[]; answers?: any[]; monthClose?: any; reviseFails?: boolean; reviews?: any[] } = {}) {
  const answers: any[] = [...(opts.answers ?? [])];
  const leaves: any[] = [];
  const days = opts.days ?? [];
  const people = [
    { id: 'u1', name: 'Test One', employeeId: 'E1', joiningDate: D('2025-01-01'), lastWorkingDate: null, department: { name: 'Content' } },
    { id: 'u2', name: 'Test Two', employeeId: 'E2', joiningDate: D('2025-01-01'), lastWorkingDate: D('2026-12-03'), department: null },
  ];
  const prisma: any = {
    user: {
      findMany: jest.fn(() => Promise.resolve(people)),
      findUnique: jest.fn(({ where }: any) => Promise.resolve(people.find((p) => p.id === where.id) ?? null)),
    },
    employeeLeaveBalance: { findMany: jest.fn(() => Promise.resolve(opts.balances ?? [])) },
    attendanceImportRow: { groupBy: jest.fn(() => Promise.resolve(opts.imports ?? [])) },
    dailyAttendance: {
      findMany: jest.fn(() => Promise.resolve(days)),
      findUnique: jest.fn(({ where }: any) => Promise.resolve(days.find((d) => d.userId === where.userId_date.userId && d.date.getTime() === where.userId_date.date.getTime()) ?? null)),
    },
    absentDayCheck: {
      findMany: jest.fn(() => Promise.resolve(answers)),
      findUnique: jest.fn(({ where }: any) => Promise.resolve(where.id ? answers.find((a) => a.id === where.id) ?? null : answers.find((a) => a.userId === where.userId_businessDate.userId && a.businessDate.getTime() === where.userId_businessDate.businessDate.getTime()) ?? null)),
      create: jest.fn(({ data }: any) => { answers.push({ id: `c${answers.length + 1}`, decidedAt: new Date('2026-12-14T06:00:00Z'), ...data }); return Promise.resolve(); }),
      delete: jest.fn(({ where }: any) => { answers.splice(answers.findIndex((a) => a.id === where.id), 1); return Promise.resolve(); }),
    },
    attendanceMonthClose: {
      findMany: jest.fn(() => Promise.resolve(opts.monthClose ? [opts.monthClose] : [])),
      findUnique: jest.fn(() => Promise.resolve(opts.monthClose ?? null)),
    },
    operationalEvent: { findMany: jest.fn(() => Promise.resolve(opts.reviews ?? [])) },
    leaveRequest: {
      findMany: jest.fn(() => Promise.resolve([{ id: 'late1' }])),
      count: jest.fn(() => Promise.resolve(0)),
      create: jest.fn(({ data }: any) => { const l = { id: `lv${leaves.length + 1}`, ...data }; leaves.push(l); return Promise.resolve(l); }),
      update: jest.fn(({ where, data }: any) => { Object.assign(leaves.find((l) => l.id === where.id), data); return Promise.resolve(); }),
    },
    attendanceRegularization: { create: jest.fn(() => Promise.resolve({ id: 'reg1' })) },
    $transaction: (fn: any) => fn(prisma),
  };
  const tva: any = { companyToday: () => '2026-12-14', now: () => new Date('2026-12-14T06:00:00Z'), financialYear: () => ({ startYear: 2026 }) };
  const policy: any = { isHrOrAdmin: (a: any) => !!a.isHR || a.role === 'ADMIN' || a.role === 'SUPER_ADMIN' };
  const hrAccess: any = { assertTab: jest.fn(() => Promise.resolve({ kind: 'COMPANY' })) };
  const scopes: any = { userWhere: () => ({}) };
  const evaluator: any = { reviseForApprovedCorrection: jest.fn(() => (opts.reviseFails ? Promise.reject(new Error('Not official')) : Promise.resolve({}))) };
  const settlement: any = { settleAndApprove: jest.fn(({ leaveId }: any) => { Object.assign(leaves.find((l) => l.id === leaveId), { status: 'APPROVED' }); return Promise.resolve({ settlement: { paidDays: 1, unpaidDays: 0 } }); }) };
  const balances: any = { getLeaveBalance: jest.fn(() => Promise.resolve({ allocation: 1.5, approved: 0 })) };
  const service = new AbsentDaysService(prisma, tva, policy, hrAccess, scopes, evaluator, settlement, balances);
  return { service, prisma, answers, leaves, evaluator, settlement };
}

const absent = (userId: string, date: string, status = 'ABSENT') => ({ userId, date: D(date), status, calculationReason: 'NO_EVIDENCE_ON_WORKING_DAY' });

describe('rules', () => {
  it('later day, next day, a person\'s own cut-off else the company\'s, and the reason in words', () => {
    expect([laterDay(null, '2026-11-30'), laterDay('2026-12-01', '2026-11-30'), laterDay('2026-11-01', null)]).toEqual(['2026-11-30', '2026-12-01', '2026-11-01']);
    expect([nextDay('2026-11-30'), nextDay('2026-12-31')]).toEqual(['2026-12-01', '2027-01-01']);
    const cut = { perUser: new Map([['u1', '2026-11-30']]), company: '2026-12-05' };
    expect([cutOffFor(cut, 'u1'), cutOffFor(cut, 'u9')]).toEqual(['2026-11-30', '2026-12-05']);
    expect(absentDayText('LWP', null)).toMatch(/3 days unreported/);
    expect(absentDayText('ABSENT', 'NO_EVIDENCE_ON_WORKING_DAY')).toBe('No punch on a working day');
  });
});

describe('which days are listed', () => {
  it('nothing until a leave balance or attendance sheet has been imported', async () => {
    const { service } = rig({ days: [absent('u1', '2026-12-02')] });
    expect(await service.list(HR)).toMatchObject({ startsAfter: null, open: [] });
  });

  it('only days after the cut-off, while employed, not answered yet; paid leave left shown', async () => {
    const { service } = rig({
      balances: [{ userId: 'u1', asOfDate: D('2026-11-30') }],
      imports: [{ userId: 'u2', _max: { businessDate: D('2026-12-01') } }],
      days: [absent('u1', '2026-12-05'), absent('u1', '2026-12-04', 'LWP'), absent('u1', '2026-11-28'), absent('u2', '2026-12-01'), absent('u2', '2026-12-02'), absent('u2', '2026-12-04')],
      answers: [{ id: 'c0', userId: 'u1', businessDate: D('2026-12-04'), decision: 'ABSENT', actorName: 'Test HR', decidedAt: new Date('2026-12-14T05:00:00Z') }],
    });
    const out = await service.list(HR);
    expect(out.startsAfter).toBe('2026-12-01');
    // u1: 28 Nov is before the balance day, 4 Dec is answered. u2: 1 Dec is the import's last day, 4 Dec is after leaving.
    expect(out.open.map((r) => `${r.name} ${r.date}`)).toEqual(['Test One 2026-12-05', 'Test Two 2026-12-02']);
    expect(out.open[0]).toMatchObject({ paidLeft: 1.5, why: 'No punch on a working day', blocked: null });
    expect(out.answered).toEqual([expect.objectContaining({ name: 'Test One', decision: 'ABSENT', canUndo: true })]);
  });

  it('searching for a name never moves where the list starts (the start date is read for the whole company)', async () => {
    const { service, prisma } = rig({ balances: [{ userId: 'u1', asOfDate: D('2026-11-30') }], days: [absent('u2', '2026-12-02')] });
    const out = await service.list(HR, { search: 'Two' });
    expect(out.startsAfter).toBe('2026-11-30');
    expect(prisma.employeeLeaveBalance.findMany.mock.calls[0][0].where.userId).toBeUndefined();
    expect(prisma.attendanceImportRow.groupBy.mock.calls[0][0].where.userId).toEqual({ not: null });
  });

  it('HR to review: a day put aside in a closed month is listed before any import, until HR keeps it as recorded', async () => {
    const day = { id: 'd1', ...absent('u1', '2026-07-03') };
    const reviews = [{ entityId: 'd1', timestamp: new Date('2026-12-10T06:00:00Z'), metadata: { leaveRequestId: 'late1', reason: 'MONTH_CLOSED' } }];
    // Answered as absent before the leave was approved: still to review.
    const { service, answers, prisma } = rig({ days: [day], reviews, answers: [{ id: 'c0', userId: 'u1', businessDate: D('2026-07-03'), decision: 'ABSENT', actorName: 'Test HR', decidedAt: new Date('2026-12-01T06:00:00Z') }] });
    prisma.absentDayCheck.update = jest.fn(({ data }: any) => { Object.assign(answers[0], data); return Promise.resolve(); });
    const out = await service.list(HR);
    expect(out.open).toEqual([expect.objectContaining({ userId: 'u1', date: '2026-07-03', review: true, blocked: 'The month was already closed for payroll, so nothing was changed.' })]);
    const kept = await service.decide(HR, { items: [{ userId: 'u1', date: '2026-07-03' }], decision: 'ABSENT' });
    expect(kept.results[0]).toMatchObject({ ok: true, message: 'Kept as recorded.' });
    expect((await service.list(HR)).open).toEqual([]);
  });

  it('a review whose leave was cancelled since is no longer listed', async () => {
    const { service } = rig({ days: [{ id: 'd1', ...absent('u1', '2026-07-03') }], reviews: [{ entityId: 'd1', timestamp: new Date(), metadata: { leaveRequestId: 'gone', reason: 'MONTH_CLOSED' } }] });
    expect((await service.list(HR)).open).toEqual([]);
  });

  it('a team lead sees the days but cannot answer', async () => {
    const { service } = rig({ balances: [{ userId: 'u1', asOfDate: D('2026-11-30') }], days: [absent('u1', '2026-12-05')] });
    const out = await service.list(LEAD);
    expect(out.can.decide).toBe(false);
    expect(out.open).toHaveLength(1);
    await expect(service.decide(LEAD, { items: [{ userId: 'u1', date: '2026-12-05' }], decision: 'ABSENT' })).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('HR answers', () => {
  it('ABSENT is recorded with who answered, and can be undone', async () => {
    const { service, answers } = rig({ days: [absent('u1', '2026-12-05')] });
    expect(await service.decide(HR, { items: [{ userId: 'u1', date: '2026-12-05' }], decision: 'ABSENT' })).toMatchObject({ done: 1, failed: 0 });
    expect(answers[0]).toMatchObject({ decision: 'ABSENT', actorName: 'Test HR' });
    await service.undo(HR, answers[0].id);
    expect(answers).toHaveLength(0);
  });

  it('LEAVE adds an approved leave for that day, settled by HR, revises the day and records the answer', async () => {
    const { service, answers, leaves, evaluator, settlement } = rig({ days: [absent('u1', '2026-12-05')] });
    const out = await service.decide(ADMIN, { items: [{ userId: 'u1', date: '2026-12-05' }], decision: 'LEAVE', leaveType: 'PAID', note: 'Called in sick' });
    expect(out).toMatchObject({ done: 1, results: [expect.objectContaining({ ok: true, message: 'Leave: paid.' })] });
    expect(leaves[0]).toMatchObject({ userId: 'u1', type: 'ANNUAL', approvalStage: 'HR_REVIEW', reason: 'Called in sick', status: 'APPROVED' });
    expect(settlement.settleAndApprove).toHaveBeenCalledWith({ leaveId: 'lv1', hrApproverId: 'a1' });
    expect(evaluator.reviseForApprovedCorrection).toHaveBeenCalledWith(expect.anything(), 'u1', '2026-12-05', 'reg1', { authority: 'INDIVIDUAL_REVIEW' });
    expect(answers[0]).toMatchObject({ decision: 'LEAVE', leaveRequestId: 'lv1', paidDays: 1, unpaidDays: 0 });
    // A LEAVE answer is changed from its leave request, not undone here.
    await expect(service.undo(ADMIN, answers[0].id)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('when the day cannot follow, the leave is withdrawn and the day stays listed', async () => {
    const { service, answers, leaves } = rig({ days: [absent('u1', '2026-12-05')], reviseFails: true });
    const out = await service.decide(HR, { items: [{ userId: 'u1', date: '2026-12-05' }], decision: 'LEAVE', leaveType: 'UNPAID' });
    expect(out).toMatchObject({ done: 0, failed: 1 });
    expect(leaves[0]).toMatchObject({ type: 'UNPAID', status: 'CANCELLED' });
    expect(answers).toHaveLength(0);
  });

  it('refused: a day no longer absent, a day already answered, a month sent to Finance; others in the batch still go through', async () => {
    const { service } = rig({
      days: [absent('u1', '2026-12-05'), { ...absent('u1', '2026-12-06'), status: 'PRESENT' }, absent('u2', '2026-12-02')],
      answers: [{ id: 'c0', userId: 'u2', businessDate: D('2026-12-02'), decision: 'ABSENT', actorName: 'Test HR' }],
    });
    const out = await service.decide(HR, { items: [{ userId: 'u1', date: '2026-12-05' }, { userId: 'u1', date: '2026-12-06' }, { userId: 'u2', date: '2026-12-02' }], decision: 'ABSENT' });
    expect(out.done).toBe(1);
    expect(out.results.map((r) => r.message)).toEqual(['Kept as absent.', 'This day is no longer absent.', 'Already answered by Test HR.']);
    const sent = rig({ days: [absent('u1', '2026-11-05')], monthClose: { month: '2026-11', status: 'SENT' } });
    expect((await sent.service.decide(HR, { items: [{ userId: 'u1', date: '2026-11-05' }], decision: 'LEAVE' })).results[0].message).toMatch(/sent to Finance/);
  });
});
