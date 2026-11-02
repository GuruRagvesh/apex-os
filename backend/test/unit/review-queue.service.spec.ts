import { ReviewQueueService } from '../../src/modules/platform/review-queue/review-queue.service';
import { makeRawSqlDouble } from '../helpers/raw-sql-double';

function makeService(overrides: { prisma?: any; corrections?: any } = {}) {
  const prisma = overrides.prisma ?? {};
  const corrections = overrides.corrections ?? {};
  const service = new ReviewQueueService(
    prisma,
    {} as any,
    corrections,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    { log: jest.fn().mockResolvedValue(undefined) } as any,
  );
  return { service, prisma, corrections };
}

describe('ReviewQueueService', () => {
  it('takes the forwarding advisory lock with executeRaw so PostgreSQL void is not deserialized', async () => {
    const raw = makeRawSqlDouble();
    const tx = {
      ...raw,
      reviewQueueAssignment: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn().mockResolvedValue({ id: 'assignment-1' }),
      },
    };
    const prisma = { $transaction: jest.fn((work: (client: any) => unknown) => work(tx)) };
    const { service } = makeService({ prisma });
    jest.spyOn(service as any, 'authorizedItem').mockResolvedValue({
      id: 'correction-1',
      requestType: 'ATTENDANCE_CORRECTION',
      subjectUserId: 'employee-1',
      details: {},
    });
    jest.spyOn(service, 'forwardCandidates').mockResolvedValue({
      items: [{ id: 'reviewer-2', name: 'Reviewer Two', employeeId: null, role: 'ADMIN', department: null }],
    });

    await expect(service.forward(
      { id: 'reviewer-1' },
      'ATTENDANCE_CORRECTION',
      'correction-1',
      { reviewerId: 'reviewer-2', reason: 'Please review' },
    )).resolves.toMatchObject({ forwarded: true });

    expect(raw.$executeRaw).toHaveBeenCalledTimes(1);
    expect(raw.$queryRaw).not.toHaveBeenCalled();
    expect(raw.statements[0]).toContain('pg_advisory_xact_lock');
  });

  it('uses the compatibility decision writer when the correction workflow flag is off', async () => {
    const corrections = {
      enabled: jest.fn().mockResolvedValue(false),
      decide: jest.fn(),
      decideCompatibility: jest.fn().mockResolvedValue({ status: 'APPROVED', decisionProtocolVersion: 1 }),
    };
    const prisma = {
      reviewQueueAssignment: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const { service } = makeService({ prisma, corrections });
    jest.spyOn(service as any, 'authorizedItem').mockResolvedValue({
      id: 'correction-1',
      requestType: 'ATTENDANCE_CORRECTION',
      subjectUserId: 'employee-1',
      details: { currentFingerprint: 'fingerprint-1' },
    });

    await expect(service.decide(
      { id: 'reviewer-1' },
      'ATTENDANCE_CORRECTION',
      'correction-1',
      { decision: 'APPROVE', reason: 'Looks correct' },
    )).resolves.toMatchObject({ status: 'APPROVED' });

    expect(corrections.decide).not.toHaveBeenCalled();
    expect(corrections.decideCompatibility).toHaveBeenCalledWith('reviewer-1', 'correction-1', {
      decision: 'APPROVE',
      reason: 'Looks correct',
      reviewedFingerprint: 'fingerprint-1',
      confirmCreatorDecision: false,
    });
  });

  it('keeps an old pending leave in the queue when more than 200 newer decided rows exist', async () => {
    const employee = { id: 'employee-1', employeeId: 'TE-1', name: 'Asha', avatar: null, photoUrl: null, designation: null, role: { name: 'EMPLOYEE' }, department: null };
    const leave = (id: string, status: string, day: number) => ({
      id, userId: employee.id, user: employee, reason: 'Leave', status, type: 'CASUAL', isHalfDay: false,
      createdAt: new Date(Date.UTC(2026, 0, day)), startDate: new Date('2026-11-02'), endDate: new Date('2026-11-02'),
    });
    const leaves = [leave('old-pending', 'PENDING', 1), ...Array.from({ length: 250 }, (_, i) => leave(`decided-${i}`, 'APPROVED', 2 + i))];
    // Mimics the database: filter by status, newest first, then apply take.
    const leaveRequest = {
      findMany: jest.fn(async ({ where, take }: any) => leaves
        .filter((row) => where.status.in.includes(row.status))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, take ?? Infinity)),
    };
    const none = { findMany: jest.fn().mockResolvedValue([]) };
    const prisma = {
      leaveRequest, attendanceRegularization: none, departmentTransfer: none, punchEvidenceReview: none,
      retentionRuleProposal: none, userLegalHold: none, fnfAdjustmentRequest: none,
    };
    const { service } = makeService({ prisma });

    const items = await (service as any).pendingItems();

    expect(items.filter((item: any) => item.status === 'PENDING').map((item: any) => item.id)).toEqual(['old-pending']);
    // Decided history stays bounded.
    expect(items.filter((item: any) => item.status === 'APPROVED')).toHaveLength(200);
  });
});
