import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { TVAService } from '../../src/common/services/tva.service';
import { LeaveService, normalizeRejectionReason } from '../../src/modules/operations/leave/leave.service';
import { RejectLeaveRequestDto } from '../../src/modules/operations/leave/dto/reject-leave-request.dto';

// Leave page redesign (3 Dec): the approver's rejection reason is kept and shown to the
// employee, and the employee can cancel their own Pending request. Prisma is mocked.

const tvaOf = () => new TVAService({ get: () => undefined } as unknown as ConfigService);

const PENDING = {
  id: 'lv-1',
  userId: 'emp-1',
  type: 'ANNUAL',
  status: 'PENDING',
  approvalStage: 'MANAGER_REVIEW',
  startDate: new Date('2026-12-08T00:00:00.000Z'),
  endDate: new Date('2026-12-10T00:00:00.000Z'),
  isHalfDay: false,
  routingSnapshotId: null,
  user: { id: 'emp-1', name: 'Aarav Shah', departmentId: 'dep-1' },
};

function rig(row: any = PENDING) {
  const writes: any[] = [];
  const notify = jest.fn().mockResolvedValue(undefined);
  const prisma: any = {
    leaveRequest: {
      findUnique: jest.fn().mockResolvedValue(row),
      updateMany: jest.fn(({ data }: any) => { writes.push(data); return Promise.resolve({ count: 1 }); }),
      update: jest.fn(({ data }: any) => { writes.push(data); return Promise.resolve({ ...row, ...data }); }),
    },
    user: { findUnique: jest.fn().mockResolvedValue({ id: 'mgr-1', name: 'Krunal Mehta', role: { name: 'MANAGER' } }), findMany: jest.fn().mockResolvedValue([]) },
    routingSnapshot: { findUnique: jest.fn().mockResolvedValue(null) },
    leaveEvidence: { count: jest.fn().mockResolvedValue(0) },
  };
  const service = new LeaveService(
    prisma,
    { emitLeaveStatusChanged: jest.fn() } as any,
    { sendNotification: notify } as any,
    { get: () => 'http://localhost:3000' } as any,
    { log: jest.fn().mockResolvedValue(undefined) } as any,
    {
      assertCanApproveReject: jest.fn().mockResolvedValue(undefined),
      findAccessibleLeave: jest.fn().mockResolvedValue(row),
    } as any,
    { getDurationForRequest: jest.fn().mockResolvedValue(3) } as any,
    {} as any,
    { isHrOrAdmin: () => false } as any,
    tvaOf(),
    { get: jest.fn().mockResolvedValue({ leaveApprovalEnabled: false }) } as any,
    { resolveApproverChainFor: jest.fn().mockResolvedValue([]) } as any,
  );
  return { service, prisma, writes, notify };
}

describe('leave rejection reason', () => {
  it('reject saves a trimmed reason and tells the employee', async () => {
    const { service, writes, notify } = rig();
    await service.reject('lv-1', 'mgr-1', { id: 'mgr-1' }, '   Team already short that week  ');
    expect(writes[0]).toMatchObject({ status: 'REJECTED', rejectedBy: 'mgr-1', rejectionReason: 'Team already short that week' });
    expect(notify.mock.calls[0][2].message).toContain('Reason: “Team already short that week”');
  });

  it('reject without a reason still works and stores no reason', async () => {
    const { service, writes, notify } = rig();
    await service.reject('lv-1', 'mgr-1', { id: 'mgr-1' });
    expect(writes[0]).toMatchObject({ status: 'REJECTED', rejectedBy: 'mgr-1', rejectionReason: null });
    expect(notify.mock.calls[0][2].message).not.toContain('Reason:');
  });

  it('a whitespace-only reason is stored as no reason', async () => {
    const { service, writes } = rig();
    await service.reject('lv-1', 'mgr-1', { id: 'mgr-1' }, '    ');
    expect(writes[0].rejectionReason).toBeNull();
  });

  it('a reason over 500 characters is refused before anything is written', async () => {
    const { service, writes } = rig();
    await expect(service.reject('lv-1', 'mgr-1', { id: 'mgr-1' }, 'x'.repeat(501))).rejects.toBeInstanceOf(BadRequestException);
    expect(writes).toHaveLength(0);
  });

  it('normalizeRejectionReason trims, empties to null and refuses non-text', () => {
    expect(normalizeRejectionReason('  ok ')).toBe('ok');
    expect(normalizeRejectionReason(undefined)).toBeNull();
    expect(normalizeRejectionReason('')).toBeNull();
    expect(() => normalizeRejectionReason(42)).toThrow(BadRequestException);
  });

  it('the DTO accepts an empty body and caps the reason at 500 characters', async () => {
    expect(await validate(plainToInstance(RejectLeaveRequestDto, {}))).toHaveLength(0);
    expect(await validate(plainToInstance(RejectLeaveRequestDto, { reason: 'Coverage' }))).toHaveLength(0);
    expect(await validate(plainToInstance(RejectLeaveRequestDto, { reason: 'x'.repeat(501) }))).not.toHaveLength(0);
    expect(await validate(plainToInstance(RejectLeaveRequestDto, { reason: 7 }))).not.toHaveLength(0);
  });

  it('list and detail rows carry the reason and the rejector name', async () => {
    const rejected = { ...PENDING, status: 'REJECTED', rejectedBy: 'mgr-1', rejectionReason: 'Team already short that week' };
    const { service } = rig(rejected);
    const view: any = await service.findOne('lv-1');
    expect(view.rejectionReason).toBe('Team already short that week');
    expect(view.rejectedByName).toBe('Krunal Mehta');
  });

  it('rows rejected before the reason was stored read as no reason', async () => {
    const { service } = rig({ ...PENDING, status: 'REJECTED', rejectedBy: null });
    const view: any = await service.findOne('lv-1');
    expect(view.rejectionReason).toBeNull();
    expect(view.rejectedByName).toBeNull();
  });
});

describe('leave cancel rule (Cancel request button: own Pending request only)', () => {
  it('the employee cancels their own Pending request', async () => {
    const { service, writes } = rig();
    await service.cancel('lv-1', 'emp-1');
    expect(writes[0]).toEqual({ status: 'CANCELLED' });
  });

  it('someone else cannot cancel it', async () => {
    const { service, writes } = rig();
    await expect(service.cancel('lv-1', 'mgr-1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(writes).toHaveLength(0);
  });

  it('a request that is no longer Pending cannot be cancelled', async () => {
    const { service, writes } = rig({ ...PENDING, status: 'APPROVED' });
    await expect(service.cancel('lv-1', 'emp-1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(writes).toHaveLength(0);
  });
});
