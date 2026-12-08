import 'reflect-metadata';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { AssetTicketsController } from './asset-tickets.controller';
import { AssetMailService } from './asset-mail.service';
import { ManagerDecisionDto } from './dto/asset-manager-decision.dto';
import { NO_MANAGER_REMARK } from './asset-ticket-rules';
import { AssetTicketsService } from './asset-tickets.service';
import { computeStory, registerRows, type AssetWorld } from '../../platform/hr-analytics/assets/hr-assets.compute';

const HR = { id: 'hr-1', name: 'Hema Testname', email: 'hr@example.test', departmentId: 'dept-hr', role: { name: 'ADMIN' } };
const EMPLOYEE = { id: 'emp-1', name: 'Shalini', role: { name: 'EMPLOYEE' } };
/** HR staff on an ordinary role. Ticket code never reads the HR flag (hr-authority.spec enforces that), so it is left off. */
const HR_STAFF = { id: 'hr-2', name: 'Harini Testname', role: { name: 'EMPLOYEE' } };

function setup() {
  const prisma: any = {
    user: { findUnique: jest.fn() },
    assetType: { findMany: jest.fn().mockResolvedValue([{ name: 'Laptop' }, { name: 'Mouse' }, { name: 'Monitor' }]) },
    assetRequest: { create: jest.fn().mockResolvedValue({ id: 'req-1' }), findUnique: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    assetForm: { findMany: jest.fn().mockResolvedValue([]) },
    ticket: { delete: jest.fn().mockResolvedValue({}), findUnique: jest.fn(), update: jest.fn() },
    ticketHistory: { create: jest.fn().mockResolvedValue({}) },
    assetAllocation: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), create: jest.fn().mockResolvedValue({ id: 'al-new' }) },
    companyAsset: { findUnique: jest.fn(), update: jest.fn().mockResolvedValue({}) },
    assetAuditEvent: { create: jest.fn().mockResolvedValue({}) },
    assetFormItem: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  prisma.user.findFirst = jest.fn().mockResolvedValue(null);
  prisma.user.findMany = jest.fn().mockResolvedValue([]);
  prisma.$transaction = jest.fn((fn: any) => fn(prisma));
  const tickets: any = {
    create: jest.fn().mockResolvedValue({ id: 't-1', ticketId: 'TKT-101' }),
    findOne: jest.fn().mockResolvedValue({ id: 't-1' }),
    update: jest.fn().mockResolvedValue({}),
  };
  const assets: any = {
    listUserAllocations: jest.fn().mockResolvedValue([{ id: 'al-1', returned: false, remarks: null, conditionAtIssue: 'Good', accessories: null, asset: { id: 'a1', assetCode: 'L-36', status: 'ALLOCATED', brandModel: 'Lenovo', assetType: { name: 'Laptop' } } }]),
    companyToday: jest.fn().mockReturnValue('2026-12-08'),
    assertCanReadPersonAssets: jest.fn().mockResolvedValue(undefined), // the read check (HR, admins or the person) is tested in profile-assets-hr-read.spec
  };
  const mail: any = { handlers: jest.fn().mockResolvedValue([HR]), ticketRaised: jest.fn().mockResolvedValue(undefined), managerFor: jest.fn().mockResolvedValue(null) };
  const notifications: any = { sendNotification: jest.fn().mockResolvedValue({}) };
  prisma.user.findUnique.mockImplementation(({ where }: any) => Promise.resolve(where.id === 'hr-1' ? HR : { id: 'emp-1', name: 'Shalini ', departmentId: 'dept-ai', department: { name: 'AI and R&D' }, workLocation: 'Pune HQ', reportingManager: null, isActive: true }));
  return { prisma, tickets, assets, mail, notifications, service: new AssetTicketsService(prisma, tickets, assets, mail, notifications) };
}

describe('AssetTicketsService.create', () => {
  it('raises a Help ticket to the HR handler, with no due date, and stores the asset details', async () => {
    const { service, tickets, prisma, mail } = setup();
    const result = await service.create(EMPLOYEE, { kind: 'NEW', title: 'Joining kit', items: [{ assetType: 'Laptop' }, { assetType: 'Mouse', quantity: 2 }] });

    expect(result).toEqual({ ticketId: 't-1', ticketCode: 'TKT-101', requestId: 'req-1', nextStep: 'HR' });
    const [ticketData, creatorId] = tickets.create.mock.calls[0];
    expect(creatorId).toBe('emp-1');
    expect(ticketData).toMatchObject({ type: 'HELP', category: 'HR', title: 'Joining kit', departmentId: 'dept-ai', targetDepartmentId: 'dept-hr', assignedToId: 'hr-1', assigneeIds: ['hr-1'] });
    expect(ticketData.dueDate).toBeUndefined();
    expect(prisma.assetRequest.create.mock.calls[0][0].data).toMatchObject({ requestCode: 'TKT-101', requestType: 'ASSET_REQUEST', ticketId: 't-1', employeeId: 'emp-1', employeeName: 'Shalini' });
    expect(mail.ticketRaised).toHaveBeenCalledWith(expect.objectContaining({ ticketCode: 'TKT-101', lines: ['Laptop', 'Mouse x2'] }));
  });

  it('removes the ticket again if the asset details cannot be saved', async () => {
    const { service, prisma } = setup();
    prisma.assetRequest.create.mockRejectedValue(new Error('db down'));
    await expect(service.create(EMPLOYEE, { kind: 'NEW', title: 'x', items: [{ assetType: 'Laptop' }] })).rejects.toThrow('db down');
    expect(prisma.ticket.delete).toHaveBeenCalledWith({ where: { id: 't-1' } });
  });

  it('stops when no one in HR is set to receive asset tickets', async () => {
    const { service, mail, tickets } = setup();
    mail.handlers.mockResolvedValue([]);
    await expect(service.create(EMPLOYEE, { kind: 'NEW', title: 'x', items: [{ assetType: 'Laptop' }] })).rejects.toThrow(/No one in HR/);
    expect(tickets.create).not.toHaveBeenCalled();
  });

  it('a return lists only assets the person holds, with the reason and last working day', async () => {
    const { service, prisma, mail } = setup();
    await service.create(EMPLOYEE, { kind: 'RETURN', title: 'Leaving', returnReason: 'LEAVING', lastWorkingDay: '2099-01-31', items: [{ assetId: 'a1', condition: 'GOOD' }] });
    expect(prisma.assetRequest.create.mock.calls[0][0].data).toMatchObject({ requestType: 'ASSET_RETURN', returnReason: 'LEAVING', linkedAssetId: 'a1' });
    expect(mail.ticketRaised.mock.calls[0][0].lines).toEqual(['L-36 Laptop, Lenovo: Good', 'Reason: Leaving the company, last working day 31 Jan 2099']);
  });
});

describe('AssetTicketsService.decide', () => {
  const request = { id: 'req-1', ticketId: 't-1', requestCode: 'TKT-101', requestType: 'ASSET_REQUEST', employeeId: 'emp-1', decision: null, adminRemark: null, requestedItems: [{ assetType: 'Laptop', quantity: 1 }, { assetType: 'Monitor', quantity: 1 }] };

  it('only HR handlers and admins decide', async () => {
    const { service, mail } = setup();
    mail.handlers.mockResolvedValue([HR]);
    await expect(service.decide(EMPLOYEE, 'req-1', { decision: 'ACCEPTED' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('partial approval records each item with the reason, keeps the ticket open and tells the employee', async () => {
    const { service, prisma, tickets, notifications } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue(request);
    await service.decide(HR, 'req-1', { decision: 'PARTIAL', given: [true, false], reason: 'NOT_IN_STOCK', note: 'Monitor' });

    const data = prisma.assetRequest.updateMany.mock.calls[0][0].data;
    expect(prisma.assetRequest.updateMany.mock.calls[0][0].where).toEqual({ id: 'req-1', decision: null, cancelledAt: null, OR: [{ managerId: null }, { managerDecision: 'APPROVED' }] });
    expect(data).toMatchObject({ decision: 'PARTIAL', status: 'PARTIALLY_ACCEPTED', decisionNote: 'Not in stock: Monitor', decidedById: 'hr-1' });
    expect(data.requestedItems.map((item: any) => item.given)).toEqual([true, false]);
    expect(tickets.update).not.toHaveBeenCalled();
    expect(notifications.sendNotification).toHaveBeenCalledWith('emp-1', 'assetForm', expect.objectContaining({ message: 'Approved: Laptop. Not given: Not in stock: Monitor' }));
  });

  it('a rejection closes the ticket, with a history line naming HR', async () => {
    const { service, prisma, tickets } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue(request);
    prisma.ticket.findUnique.mockResolvedValue({ status: 'OPEN', createdById: 'emp-1', assignedToId: 'hr-1' });
    await service.decide(HR, 'req-1', { decision: 'REJECTED', reason: 'NOT_ELIGIBLE' });
    expect(tickets.update).not.toHaveBeenCalled();
    expect(prisma.ticket.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 't-1' }, data: expect.objectContaining({ status: 'CLOSED' }) }));
    expect(prisma.ticketHistory.create).toHaveBeenCalledWith({ data: { ticketId: 't-1', field: 'status', oldValue: 'OPEN', newValue: 'CLOSED', changedById: 'hr-1' } });
  });

  it('leaves an already closed or deleted ticket alone', async () => {
    for (const ticket of [{ status: 'CLOSED', createdById: 'emp-1', assignedToId: 'hr-1' }, null]) {
      const { service, prisma } = setup();
      prisma.assetRequest.findUnique.mockResolvedValue(request);
      prisma.ticket.findUnique.mockResolvedValue(ticket);
      await service.decide(HR, 'req-1', { decision: 'REJECTED', reason: 'DUPLICATE' });
      expect(prisma.ticket.update).not.toHaveBeenCalled();
    }
  });

  it('a ticket is decided once', async () => {
    const { service, prisma } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue({ ...request, decision: 'ACCEPTED' });
    await expect(service.decide(HR, 'req-1', { decision: 'ACCEPTED' })).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('AssetTicketsService.syncStage', () => {
  const approved = { id: 'req-1', ticketId: 't-1', requestCode: 'TKT-101', requestType: 'ASSET_REQUEST', employeeId: 'emp-1', decision: 'ACCEPTED', status: 'ACCEPTED', createdAt: new Date('2026-11-19T05:00:00Z'), decidedAt: new Date('2026-11-19T06:00:00Z') };
  const sent = { purpose: 'ASSIGN', status: 'SENT', sentAt: new Date('2026-11-19T07:00:00Z'), submittedAt: null, verifiedAt: null };

  it('does nothing until every stage is done', async () => {
    const { service, prisma, tickets } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue(approved);
    prisma.assetForm.findMany.mockResolvedValue([sent]);
    await service.syncStage('req-1', HR);
    expect(prisma.assetRequest.updateMany).not.toHaveBeenCalled();
    expect(tickets.update).not.toHaveBeenCalled();
  });

  it('completes the ticket once the form is completed, and tells the employee', async () => {
    const { service, prisma, notifications } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue(approved);
    prisma.ticket.findUnique.mockResolvedValue({ status: 'OPEN', createdById: 'emp-1', assignedToId: 'hr-1' });
    prisma.assetForm.findMany.mockResolvedValue([{ ...sent, status: 'COMPLETED', submittedAt: new Date('2026-11-19T08:00:00Z'), verifiedAt: new Date('2026-11-19T08:00:00Z') }]);
    await service.syncStage('req-1', HR);
    expect(prisma.assetRequest.updateMany).toHaveBeenCalledWith({ where: { id: 'req-1', status: { not: 'COMPLETED' } }, data: { status: 'COMPLETED' } });
    expect(prisma.ticket.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 't-1' }, data: expect.objectContaining({ status: 'DONE' }) }));
    expect(notifications.sendNotification).toHaveBeenCalledWith('emp-1', 'assetForm', expect.objectContaining({ dedupeKey: 'asset-ticket-completed:req-1' }));
  });

  it('ignores undecided, rejected and already completed tickets', async () => {
    for (const row of [{ ...approved, decision: null }, { ...approved, decision: 'REJECTED' }, { ...approved, status: 'COMPLETED' }]) {
      const { service, prisma } = setup();
      prisma.assetRequest.findUnique.mockResolvedValue(row);
      await service.syncStage('req-1', HR);
      expect(prisma.assetForm.findMany).not.toHaveBeenCalled();
    }
  });
});

describe('AssetTicketsService.sendHrReminders', () => {
  const now = new Date('2026-11-20T04:30:00Z');
  const waiting = (id: string, createdAt: string, over: any = {}) => ({
    id, ticketId: `t-${id}`, requestCode: `TKT-${id}`, requestType: 'ASSET_REQUEST', employeeName: 'Shalini', requestedItems: [{ assetType: 'Laptop', quantity: 1 }],
    decision: null, status: 'SUBMITTED', createdAt: new Date(createdAt), hrReminderCount: 0, hrLastReminderAt: null, ...over,
  });
  const reminderSetup = () => {
    const s = setup();
    s.mail.canSend = true;
    s.mail.hrReminder = jest.fn().mockResolvedValue(true);
    s.prisma.assetRequest.findMany = jest.fn();
    s.prisma.ticket.findMany = jest.fn().mockImplementation(({ where }: any) => Promise.resolve(where.id.in.map((id: string) => ({ id, status: 'OPEN', assignedTo: { id: 'hr-1', email: 'hr@example.test', isActive: true } }))));
    return s;
  };

  it('sends HR one email listing every ticket due, and nothing for a ticket raised today', async () => {
    const { service, prisma, mail, notifications } = reminderSetup();
    prisma.assetRequest.findMany.mockResolvedValue([waiting('1', '2026-11-18T05:00:00Z', { hrReminderCount: 1, hrLastReminderAt: new Date('2026-11-19T04:30:00Z') }), waiting('2', '2026-11-19T05:00:00Z'), waiting('3', '2026-11-20T03:00:00Z')]);
    const out = await service.sendHrReminders(now);
    expect(out).toEqual({ emails: 1, tickets: 2 });
    expect(mail.hrReminder).toHaveBeenCalledTimes(1);
    const [to, lines] = mail.hrReminder.mock.calls[0];
    expect(to).toBe('hr@example.test');
    expect(lines.map((l: any) => l.ticketCode)).toEqual(['TKT-1', 'TKT-2']);
    expect(lines[0].line).toContain('waiting 2 days');
    expect(prisma.assetRequest.updateMany).toHaveBeenCalledWith({ where: { id: '1', decision: null, hrReminderCount: 1 }, data: { hrReminderCount: { increment: 1 }, hrLastReminderAt: now } });
    expect(notifications.sendNotification).toHaveBeenCalledWith('hr-1', 'assetForm', expect.objectContaining({ message: 'TKT-1, TKT-2' }));
  });

  it('undoes the count when the email fails, so the next run tries again', async () => {
    const { service, prisma, mail } = reminderSetup();
    prisma.assetRequest.findMany.mockResolvedValue([waiting('2', '2026-11-19T05:00:00Z')]);
    mail.hrReminder.mockResolvedValue(false);
    expect(await service.sendHrReminders(now)).toEqual({ emails: 0, tickets: 0 });
    expect(prisma.assetRequest.updateMany).toHaveBeenLastCalledWith({ where: { id: '2', hrReminderCount: 1 }, data: { hrReminderCount: 0, hrLastReminderAt: null } });
  });

  it('does nothing without an email provider', async () => {
    const { service, prisma, mail } = reminderSetup();
    mail.canSend = false;
    expect(await service.sendHrReminders(now)).toMatchObject({ emails: 0 });
    expect(prisma.assetRequest.findMany).not.toHaveBeenCalled();
  });
});

describe('AssetTicketsService: give to a colleague and lost or stolen (Block 7 item 3a)', () => {
  const COLLEAGUE = { id: 'u-9', name: 'Asha Test ', department: { name: 'Ops' }, reportingManager: null };

  it('give to a colleague stores the item and the colleague, who must be active and not the requester', async () => {
    const { service, prisma, mail } = setup();
    prisma.user.findFirst.mockResolvedValue(COLLEAGUE);
    await service.create(EMPLOYEE, { kind: 'TRANSFER', title: 'Give laptop', description: 'Why: Changing teams', items: [{ assetId: 'a1' }], transferToUserId: 'u-9' });
    expect(prisma.user.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'u-9', isActive: true });
    expect(prisma.assetRequest.create.mock.calls[0][0].data).toMatchObject({ requestType: 'GIVE_TO_COLLEAGUE', linkedAssetId: 'a1', transferToUserId: 'u-9', requestedAssetType: null });
    expect(mail.ticketRaised.mock.calls[0][0].lines).toEqual(['L-36 Laptop, Lenovo', 'Give to: Asha Test']);
  });

  it('refuses giving to yourself or to someone who is not an active colleague', async () => {
    const { service, prisma, tickets } = setup();
    await expect(service.create(EMPLOYEE, { kind: 'TRANSFER', title: 'x', items: [{ assetId: 'a1' }], transferToUserId: 'emp-1' })).rejects.toThrow(/not yourself/);
    prisma.user.findFirst.mockResolvedValue(null);
    await expect(service.create(EMPLOYEE, { kind: 'TRANSFER', title: 'x', items: [{ assetId: 'a1' }], transferToUserId: 'u-gone' })).rejects.toThrow(/active colleague/);
    expect(tickets.create).not.toHaveBeenCalled();
  });

  it('lost or stolen stores when and where, checked against the company date', async () => {
    const { service, prisma, assets } = setup();
    await service.create(EMPLOYEE, { kind: 'LOST', title: 'Lost laptop', items: [{ assetId: 'a1' }], lostOn: '2026-12-07', lostPlace: 'Client office' });
    expect(assets.companyToday).toHaveBeenCalled();
    const data = prisma.assetRequest.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ requestType: 'LOST_OR_STOLEN', lostPlace: 'Client office', linkedAssetId: 'a1' });
    expect(data.lostOn.toISOString()).toBe('2026-12-07T00:00:00.000Z');
    await expect(service.create(EMPLOYEE, { kind: 'LOST', title: 'x', items: [{ assetId: 'a1' }], lostOn: '2026-12-09' })).rejects.toThrow(/future/);
  });

  it('colleagues: active people other than me, with id, name and department only (no emails)', async () => {
    const { service, prisma } = setup();
    prisma.user.findMany.mockResolvedValue([{ id: 'u-9', name: ' Asha Test ', department: { name: 'Ops' } }, { id: 'u-8', name: 'Person One', department: null }]);
    expect(await service.colleagues(EMPLOYEE)).toEqual([{ id: 'u-9', name: 'Asha Test', department: 'Ops' }, { id: 'u-8', name: 'Person One', department: null }]);
    const query = prisma.user.findMany.mock.calls[0][0];
    expect(query.where).toMatchObject({ isActive: true, id: { not: 'emp-1' } });
    expect(Object.keys(query.select).sort()).toEqual(['department', 'id', 'name']);
  });
});

describe('AssetTicketsService.cancel', () => {
  const waiting = { id: 'req-1', ticketId: 't-1', requestCode: 'TKT-101', requestType: 'ASSET_REQUEST', employeeId: 'emp-1', decision: null, cancelledAt: null, status: 'SUBMITTED' };

  it('only the person who raised it can cancel (403 for anyone else, HR included)', async () => {
    const { service, prisma } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue(waiting);
    await expect(service.cancel({ id: 'emp-2', role: { name: 'EMPLOYEE' } }, 'req-1', { reason: 'Not needed' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.cancel(HR, 'req-1', { reason: 'Not needed' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.assetRequest.updateMany).not.toHaveBeenCalled();
  });

  it('needs a reason of at most 500 characters', async () => {
    const { service, prisma } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue(waiting);
    await expect(service.cancel(EMPLOYEE, 'req-1', { reason: '  ' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.cancel(EMPLOYEE, 'req-1', { reason: 'x'.repeat(501) })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses once HR has decided or it is already cancelled (409)', async () => {
    const { service, prisma } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue({ ...waiting, decision: 'ACCEPTED' });
    await expect(service.cancel(EMPLOYEE, 'req-1', { reason: 'Changed my mind' })).rejects.toBeInstanceOf(ConflictException);
    prisma.assetRequest.findUnique.mockResolvedValue({ ...waiting, cancelledAt: new Date() });
    await expect(service.cancel(EMPLOYEE, 'req-1', { reason: 'Changed my mind' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('records who, when and why, and closes the ticket the way a rejection does', async () => {
    const { service, prisma } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue(waiting);
    prisma.ticket.findUnique.mockResolvedValue({ status: 'OPEN', createdById: 'emp-1', assignedToId: 'hr-1' });
    const out = await service.cancel(EMPLOYEE, 'req-1', { reason: ' Got one from my team ' });
    const call = prisma.assetRequest.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: 'req-1', decision: null, cancelledAt: null, OR: [{ managerDecision: null }, { managerDecision: 'APPROVED' }] });
    expect(call.data).toMatchObject({ cancelledById: 'emp-1', cancelReason: 'Got one from my team', status: 'CANCELLED' });
    expect(call.data.cancelledAt).toBeInstanceOf(Date);
    expect(prisma.ticket.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 't-1' }, data: expect.objectContaining({ status: 'CLOSED' }) }));
    // The employee closed it, so the history names the employee.
    expect(prisma.ticketHistory.create).toHaveBeenCalledWith({ data: { ticketId: 't-1', field: 'status', oldValue: 'OPEN', newValue: 'CLOSED', changedById: 'emp-1' } });
    expect(out).toMatchObject({ id: 'req-1', status: 'CANCELLED' });
  });

  it('tells HR in-app: the assignee and each handler once, never the employee; a failed notice keeps the cancel', async () => {
    const { service, prisma, notifications, mail } = setup() as any;
    prisma.assetRequest.findUnique.mockResolvedValue({ ...waiting, employeeName: 'Person One' });
    prisma.ticket.findUnique.mockResolvedValue({ status: 'OPEN', createdById: 'emp-1', assignedToId: 'hr-2' });
    mail.handlers.mockResolvedValue([{ id: 'hr-2' }, { id: 'hr-3' }, { id: 'emp-1' }]);
    notifications.sendNotification.mockRejectedValueOnce(new Error('down'));
    const out = await service.cancel(EMPLOYEE, 'req-1', { reason: 'Got one from my team' });
    expect(out).toMatchObject({ status: 'CANCELLED' });
    const sent = notifications.sendNotification.mock.calls.filter((c: any[]) => String(c[2]?.dedupeKey).startsWith('asset-ticket-cancelled:'));
    expect(sent.map((c: any[]) => c[0]).sort()).toEqual(['hr-2', 'hr-3']);
    expect(sent[0][2]).toMatchObject({ title: 'Person One cancelled asset ticket TKT-101', message: 'Reason: Got one from my team', link: '/tickets/t-1' });
  });

  it('loses the race to an HR decision with a 409, not a double write', async () => {
    const { service, prisma } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue(waiting);
    prisma.assetRequest.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.cancel(EMPLOYEE, 'req-1', { reason: 'x' })).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.ticket.update).not.toHaveBeenCalled();
  });

  it('HR cannot decide a cancelled request', async () => {
    const { service, prisma } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue({ ...waiting, requestedItems: [{ assetType: 'Laptop', quantity: 1 }], cancelledAt: new Date() });
    await expect(service.decide(HR, 'req-1', { decision: 'ACCEPTED' })).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('AssetTicketsService: Mark ready and Handed over', () => {
  const at = new Date('2026-12-01T05:00:00Z');
  const transfer = {
    id: 'req-1', ticketId: 't-1', requestCode: 'TKT-101', requestType: 'GIVE_TO_COLLEAGUE', employeeId: 'emp-1', employeeName: 'Shalini', decision: 'ACCEPTED', status: 'ACCEPTED',
    createdAt: at, decidedAt: at, readyAt: null, handedOverAt: null, cancelledAt: null, transferToUserId: 'u-9', linkedAssetId: 'a1',
    requestedItems: [{ assetId: 'a1', assetCode: 'L-36', assetType: 'Laptop', brandModel: 'Lenovo', given: true }],
  };
  const COLLEAGUE = { id: 'u-9', name: 'Asha Test', department: { name: 'Ops' }, reportingManager: null };

  it('only HR marks ready or handed over (403 for the employee)', async () => {
    const { service, prisma } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue(transfer);
    await expect(service.ready(EMPLOYEE, 'req-1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.handedOver(EMPLOYEE, 'req-1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.assetRequest.updateMany).not.toHaveBeenCalled();
  });

  it('mark ready needs an approved request of a kind that hands something over', async () => {
    const { service, prisma } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue({ ...transfer, decision: null, status: 'SUBMITTED' });
    await expect(service.ready(HR, 'req-1')).rejects.toBeInstanceOf(ConflictException);
    prisma.assetRequest.findUnique.mockResolvedValue({ ...transfer, requestType: 'LOST_OR_STOLEN' });
    await expect(service.ready(HR, 'req-1')).rejects.toBeInstanceOf(BadRequestException);
    prisma.assetRequest.findUnique.mockResolvedValue({ ...transfer, readyAt: at });
    await expect(service.ready(HR, 'req-1')).rejects.toBeInstanceOf(ConflictException);
  });

  it('mark ready records who and when with a guard against double clicks, and tells the employee', async () => {
    const { service, prisma, notifications } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue(transfer);
    await service.ready(HR, 'req-1');
    const call = prisma.assetRequest.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: 'req-1', readyAt: null, cancelledAt: null, decision: { in: ['ACCEPTED', 'PARTIAL'] } });
    expect(call.data).toMatchObject({ readyById: 'hr-1' });
    expect(notifications.sendNotification).toHaveBeenCalledWith('emp-1', 'assetForm', expect.objectContaining({ dedupeKey: 'asset-ticket-ready:req-1' }));
    prisma.assetRequest.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.ready(HR, 'req-1')).rejects.toBeInstanceOf(ConflictException);
  });

  it('handed over needs Mark ready first', async () => {
    const { service, prisma } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue(transfer);
    await expect(service.handedOver(HR, 'req-1')).rejects.toThrow(/ready first/);
  });

  it('a transfer moves the item in one transaction: closes the giver assignment, opens the colleague one, logs it, completes the ticket', async () => {
    const { service, prisma, assets } = setup();
    const ready = { ...transfer, readyAt: at };
    prisma.assetRequest.findUnique.mockResolvedValueOnce(ready).mockResolvedValue({ ...ready, handedOverAt: new Date() });
    prisma.user.findFirst.mockResolvedValue(COLLEAGUE);
    prisma.ticket.findUnique.mockResolvedValue({ status: 'OPEN', createdById: 'emp-1', assignedToId: 'hr-1' });
    await service.handedOver(HR, 'req-1');

    expect(assets.listUserAllocations).toHaveBeenCalledWith({ id: 'emp-1' }, 'emp-1');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.assetRequest.updateMany.mock.calls[0][0].where).toEqual({ id: 'req-1', handedOverAt: null, readyAt: { not: null }, cancelledAt: null });
    expect(prisma.assetAllocation.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'al-1', returned: false }, data: expect.objectContaining({ returned: true, workflowStatus: 'CLOSED', closedById: 'hr-1' }) }));
    expect(prisma.assetAllocation.updateMany.mock.calls[0][0].data.toDate.toISOString()).toBe('2026-12-08T00:00:00.000Z');
    const created = prisma.assetAllocation.create.mock.calls[0][0].data;
    expect(created).toMatchObject({ assetId: 'a1', employeeId: 'u-9', employeeName: 'Asha Test', workflowStatus: 'ACTIVE_ASSIGNMENT', createdById: 'hr-1' });
    expect(created.fromDate.toISOString()).toBe('2026-12-08T00:00:00.000Z');
    expect(prisma.companyAsset.update).toHaveBeenCalledWith({ where: { id: 'a1' }, data: { status: 'ALLOCATED' } });
    expect(prisma.assetAuditEvent.create.mock.calls[0][0].data).toMatchObject({ actorId: 'hr-1', entityType: 'ASSET', entityId: 'a1', action: 'TRANSFERRED', before: { holder: 'Shalini', allocationId: 'al-1' }, after: { holder: 'Asha Test', allocationId: 'al-new' } });
    // A transfer completes at Handed over.
    expect(prisma.assetRequest.updateMany).toHaveBeenCalledWith({ where: { id: 'req-1', status: { not: 'COMPLETED' } }, data: { status: 'COMPLETED' } });
    expect(prisma.ticket.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'DONE' }) }));
  });

  it('end to end on "Ready to collect" -> Handed over: what the service writes puts the item with the colleague, in use, and the item story shows the handover', async () => {
    const { service, prisma } = setup();
    const ready = { ...transfer, readyAt: at };
    prisma.assetRequest.findUnique.mockResolvedValueOnce(ready).mockResolvedValue({ ...ready, handedOverAt: new Date() });
    prisma.user.findFirst.mockResolvedValue(COLLEAGUE);
    prisma.ticket.findUnique.mockResolvedValue({ status: 'OPEN', createdById: 'emp-1', assignedToId: 'hr-1' });
    await service.handedOver(HR, 'req-1');

    // Replay the writes into the rows HR Management reads (allocations, item status, audit trail).
    const closed = prisma.assetAllocation.updateMany.mock.calls[0][0];
    const opened = prisma.assetAllocation.create.mock.calls[0][0].data;
    const status = prisma.companyAsset.update.mock.calls[0][0].data.status;
    const audit = prisma.assetAuditEvent.create.mock.calls[0][0].data;
    const d = (x: Date) => x.toISOString().slice(0, 10);
    const world: AssetWorld = {
      today: '2026-12-08',
      assets: [{ id: 'a1', code: 'L-36', typeId: 'tl', typeName: 'Laptop', brandModel: 'Lenovo', specification: null, serial: null, ownership: 'OWNED', vendor: null, acquiredOn: '2025-01-01', vendorReturnOn: null, cost: null, rent: null, status, chargerIncluded: false, notes: null, createdOn: '2025-01-01', updatedOn: '2026-12-08' }],
      allocations: [
        { id: closed.where.id, assetId: 'a1', holderId: 'emp-1', employeeName: 'Shalini', fromDate: '2026-01-05', toDate: d(closed.data.toDate), returned: closed.data.returned, workflowStatus: closed.data.workflowStatus, conditionAtReturn: null, createdOn: '2026-01-05', updatedOn: '2026-12-08' },
        { id: 'al-new', assetId: opened.assetId, holderId: opened.employeeId, employeeName: opened.employeeName, fromDate: d(opened.fromDate), toDate: null, returned: false, workflowStatus: opened.workflowStatus, conditionAtReturn: null, createdOn: '2026-12-08', updatedOn: '2026-12-08' },
      ],
      people: [
        { id: 'emp-1', name: 'Shalini', departmentId: 'd1', departmentName: 'AI and R&D', leftOn: null, leavesOn: null, joinsOn: null },
        { id: 'u-9', name: 'Asha Test', departmentId: 'd2', departmentName: 'Ops', leftOn: null, leavesOn: null, joinsOn: null },
      ],
      types: [{ id: 'tl', name: 'Laptop', codePrefix: 'L' }],
      departments: [{ id: 'd1', name: 'AI and R&D' }, { id: 'd2', name: 'Ops' }],
    };
    const row = registerRows(world, {}, true).find((r) => r.id === 'a1')!;
    expect(status).toBe('ALLOCATED');
    expect(row).toMatchObject({ state: 'IN_USE', holder: expect.objectContaining({ id: 'u-9', name: 'Asha Test' }) });
    const story = computeStory(world, 'a1', [], [{ actor: audit.actorName, action: audit.action, entityType: audit.entityType, entityId: audit.entityId, on: '2026-12-08', after: audit.after }])!;
    expect(story.events.filter((e) => e.on === '2026-12-08').map((e) => [e.kind, e.text, e.by])).toEqual([
      ['RETURNED', 'Returned by Shalini', null],
      ['GIVEN', 'Given to Asha Test', null],
      ['CHANGE', 'Given to Asha Test (Give to a colleague)', 'Hema Testname'],
    ]);
  });

  it('refuses (409) when the giver no longer holds the item, and moves nothing', async () => {
    const { service, prisma, assets } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue({ ...transfer, readyAt: at });
    prisma.user.findFirst.mockResolvedValue(COLLEAGUE);
    assets.listUserAllocations.mockResolvedValue([]);
    await expect(service.handedOver(HR, 'req-1')).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.assetAllocation.create).not.toHaveBeenCalled();
    expect(prisma.assetRequest.updateMany).not.toHaveBeenCalled();
  });

  it('a second click loses the claim and moves nothing', async () => {
    const { service, prisma } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue({ ...transfer, readyAt: at });
    prisma.user.findFirst.mockResolvedValue(COLLEAGUE);
    prisma.assetRequest.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.handedOver(HR, 'req-1')).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.assetAllocation.create).not.toHaveBeenCalled();
  });

  it('new and replace: handed over only records the step; stock is not moved', async () => {
    const { service, prisma } = setup();
    const row = { ...transfer, requestType: 'ASSET_REQUEST', transferToUserId: null, readyAt: at, requestedItems: [{ assetType: 'Laptop', quantity: 1, given: true }] };
    prisma.assetRequest.findUnique.mockResolvedValue(row);
    await service.handedOver(HR, 'req-1');
    expect(prisma.assetRequest.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 'req-1', handedOverAt: null, readyAt: { not: null }, cancelledAt: null }, data: { handedOverById: 'hr-1' } });
    expect(prisma.assetAllocation.create).not.toHaveBeenCalled();
    expect(prisma.assetAllocation.updateMany).not.toHaveBeenCalled();
  });
});

describe('AssetTicketsService.decide: lost or stolen', () => {
  const lost = {
    id: 'req-1', ticketId: 't-1', requestCode: 'TKT-101', requestType: 'LOST_OR_STOLEN', employeeId: 'emp-1', decision: null, cancelledAt: null, status: 'SUBMITTED', adminRemark: null,
    createdAt: new Date('2026-12-01T05:00:00Z'), decidedAt: null, lostOn: new Date('2026-11-30T00:00:00Z'), lostPlace: 'Client office', linkedAssetId: 'a1',
    requestedItems: [{ assetId: 'a1', assetCode: 'L-36', assetType: 'Laptop', brandModel: 'Lenovo' }],
  };

  it('approval marks the item missing from the lost date and place, logged with who, and completes the request', async () => {
    const { service, prisma } = setup();
    prisma.assetRequest.findUnique.mockResolvedValueOnce(lost).mockResolvedValue({ ...lost, decision: 'ACCEPTED', status: 'ACCEPTED', decidedAt: new Date() });
    prisma.companyAsset.findUnique.mockResolvedValue({ id: 'a1', assetCode: 'L-36', status: 'ALLOCATED', missingSince: null, lastSeenNote: null });
    prisma.ticket.findUnique.mockResolvedValue({ status: 'OPEN', createdById: 'emp-1', assignedToId: 'hr-1' });
    await service.decide(HR, 'req-1', { decision: 'ACCEPTED' });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.companyAsset.update).toHaveBeenCalledWith({ where: { id: 'a1' }, data: { missingSince: lost.lostOn, lastSeenNote: 'Client office' } });
    expect(prisma.assetAuditEvent.create.mock.calls[0][0].data).toMatchObject({
      actorId: 'hr-1', actorName: HR.name, entityType: 'ASSET', entityId: 'a1', action: 'MARKED_MISSING',
      before: { missingSince: null, lastSeenNote: null }, after: { missingSince: '2026-11-30', lastSeenNote: 'Client office' },
    });
    // Nothing is retired automatically.
    expect(prisma.companyAsset.update.mock.calls[0][0].data.status).toBeUndefined();
    expect(prisma.assetRequest.updateMany).toHaveBeenCalledWith({ where: { id: 'req-1', status: { not: 'COMPLETED' } }, data: { status: 'COMPLETED' } });
  });

  it('a rejection marks nothing', async () => {
    const { service, prisma } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue(lost);
    prisma.ticket.findUnique.mockResolvedValue({ status: 'OPEN', createdById: 'emp-1', assignedToId: 'hr-1' });
    await service.decide(HR, 'req-1', { decision: 'REJECTED', reason: 'OTHER', note: 'Found in the office' });
    expect(prisma.companyAsset.update).not.toHaveBeenCalled();
    expect(prisma.assetAuditEvent.create).not.toHaveBeenCalled();
  });

  it('an item that already left the company cannot be marked missing (409)', async () => {
    const { service, prisma } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue(lost);
    prisma.companyAsset.findUnique.mockResolvedValue({ id: 'a1', assetCode: 'L-36', status: 'SCRAPPED', missingSince: null, lastSeenNote: null });
    await expect(service.decide(HR, 'req-1', { decision: 'ACCEPTED' })).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.assetRequest.updateMany).not.toHaveBeenCalled();
  });
});

describe('AssetTicketsService.forUser: the steps', () => {
  it('carries ready, handed over, cancel and the transfer / lost details', async () => {
    const { service, prisma } = setup();
    const t = new Date('2026-12-01T05:00:00Z');
    prisma.assetRequest.findMany = jest.fn().mockResolvedValue([
      { id: 'r1', ticketId: 't1', requestCode: 'TKT-1', requestType: 'GIVE_TO_COLLEAGUE', createdAt: t, decision: 'ACCEPTED', decidedAt: t, readyAt: t, handedOverAt: null, cancelledAt: null, cancelReason: null, transferToUserId: 'u-9', lostOn: null, lostPlace: null, requestedItems: [{ assetId: 'a1', assetCode: 'L-36', assetType: 'Laptop', brandModel: null }] },
      { id: 'r2', ticketId: 't2', requestCode: 'TKT-2', requestType: 'ASSET_REQUEST', createdAt: t, decision: null, decidedAt: null, readyAt: null, handedOverAt: null, cancelledAt: t, cancelReason: 'Not needed', transferToUserId: null, lostOn: null, lostPlace: null, requestedItems: [{ assetType: 'Mouse', quantity: 1 }] },
    ]);
    prisma.user.findMany.mockResolvedValue([{ id: 'u-9', name: 'Asha Test' }]);
    const rows = await service.forUser(EMPLOYEE, 'emp-1');
    expect(rows[0]).toMatchObject({ kind: 'TRANSFER', kindLabel: 'Give to a colleague', transferToName: 'Asha Test', readyAt: t, handedOverAt: null, status: { state: 'OPEN', label: 'Ready to collect' } });
    expect(rows[1]).toMatchObject({ cancelledAt: t, cancelReason: 'Not needed', canCancel: false, status: { state: 'CANCELLED', label: 'Cancelled' } });
  });
});

describe('AssetTicketsService.forTicket: photo flags (Block 7 item 3b)', () => {
  const request = { id: 'req-1', ticketId: 't-1', requestCode: 'TKT-101', requestType: 'ASSET_RETURN', employeeId: 'emp-1', employeeName: 'Asha Test', status: 'SUBMITTED', decision: null, cancelledAt: null, requestedItems: [{ assetId: 'a1', condition: 'GOOD' }], createdAt: new Date('2026-12-08T05:00:00Z') };

  it('the requester and HR may see and add while open; someone else who can see the ticket may not', async () => {
    const { service, prisma } = setup();
    prisma.assetRequest.findUnique.mockResolvedValue(request);
    expect(await service.forTicket(EMPLOYEE, 't-1')).toMatchObject({ canSeePhotos: true, canAddPhotos: true });
    expect(await service.forTicket(HR, 't-1')).toMatchObject({ canSeePhotos: true, canAddPhotos: true });
    expect(await service.forTicket({ id: 'oth-1', role: { name: 'EMPLOYEE' } }, 't-1')).toMatchObject({ canSeePhotos: false, canAddPhotos: false });
    prisma.assetRequest.findUnique.mockResolvedValue({ ...request, status: 'CANCELLED', cancelledAt: new Date() });
    expect(await service.forTicket(EMPLOYEE, 't-1')).toMatchObject({ canSeePhotos: true, canAddPhotos: false });
  });
});

describe('AssetTicketsService: repair or damage and needed by (Block 7 item 5)', () => {
  it('a repair request stores ASSET_REPAIR with the problem per held item', async () => {
    const { service, prisma, mail } = setup();
    await service.create(EMPLOYEE, { kind: 'REPAIR', title: 'Repair or damage', items: [{ assetId: 'a1', problem: 'Battery — drains fast' }] });
    expect(prisma.assetRequest.create.mock.calls[0][0].data).toMatchObject({ requestType: 'ASSET_REPAIR', linkedAssetId: 'a1', requestedAssetType: null });
    expect(mail.ticketRaised).toHaveBeenCalledWith(expect.objectContaining({ kindLabel: 'Repair or damage', lines: ['L-36 Laptop, Lenovo: Battery — drains fast'] }));
  });

  it('needed by is stored in requiredByDate for new items; never for other kinds', async () => {
    const { service, prisma } = setup();
    await service.create(EMPLOYEE, { kind: 'NEW', title: 'Kit', items: [{ assetType: 'Laptop' }], neededBy: '2099-01-15' });
    expect(prisma.assetRequest.create.mock.calls[0][0].data.requiredByDate.toISOString()).toBe('2099-01-15T00:00:00.000Z');
    await service.create(EMPLOYEE, { kind: 'LOST', title: 'x', items: [{ assetId: 'a1' }], lostOn: '2026-12-07', neededBy: '2099-01-15' });
    expect(prisma.assetRequest.create.mock.calls[1][0].data.requiredByDate).toBeNull();
  });

  it('HR approving a repair completes the request and closes the ticket as Done', async () => {
    const { service, prisma, notifications } = setup();
    const repair = { id: 'req-1', ticketId: 't-1', requestCode: 'TKT-101', requestType: 'ASSET_REPAIR', employeeId: 'emp-1', decision: null, cancelledAt: null, status: 'SUBMITTED', adminRemark: null, createdAt: new Date('2026-12-01T05:00:00Z'), decidedAt: null, requestedItems: [{ assetId: 'a1', assetCode: 'L-36', assetType: 'Laptop', brandModel: null, problem: 'Screen' }] };
    prisma.assetRequest.findUnique.mockResolvedValueOnce(repair).mockResolvedValue({ ...repair, decision: 'ACCEPTED', status: 'ACCEPTED', decidedAt: new Date() });
    prisma.ticket.findUnique.mockResolvedValue({ status: 'OPEN', createdById: 'emp-1', assignedToId: 'hr-1' });
    await service.decide(HR, 'req-1', { decision: 'ACCEPTED' });
    expect(prisma.assetRequest.updateMany).toHaveBeenCalledWith({ where: { id: 'req-1', status: { not: 'COMPLETED' } }, data: { status: 'COMPLETED' } });
    expect(prisma.ticket.update.mock.calls[0][0].data.status).toBe('DONE');
    expect(notifications.sendNotification).toHaveBeenCalledWith('emp-1', 'assetForm', expect.objectContaining({ message: 'Approved. HR will arrange the repair.' }));
  });
});

describe('manager step (Block 7 item 8)', () => {
  const MANAGER = { id: 'mgr-1', name: 'Mira Testname', role: { name: 'MANAGER' } };
  const waiting = {
    id: 'req-1', ticketId: 't-1', requestCode: 'TKT-101', requestType: 'ASSET_REQUEST', employeeId: 'emp-1', employeeName: 'Asha Testname',
    decision: null, cancelledAt: null, status: 'SUBMITTED', adminRemark: null, createdAt: new Date('2026-12-08T05:00:00Z'), decidedAt: null,
    managerId: 'mgr-1', managerName: 'Mira Testname', managerDecision: null, managerDecidedAt: null, managerNote: null,
    requestedItems: [{ assetType: 'Laptop', quantity: 1 }],
  };
  const withManager = () => {
    const s = setup();
    s.prisma.ticket.findUnique.mockResolvedValue({ status: 'OPEN', createdById: 'emp-1', assignedToId: 'hr-1' });
    const people = s.prisma.user.findUnique.getMockImplementation();
    s.prisma.user.findUnique.mockImplementation((args: any) => (args.where.id === 'mgr-1' ? Promise.resolve({ id: 'mgr-1', name: 'Mira Testname' }) : people(args)));
    return s;
  };

  describe('at submit', () => {
    it('manager-step kinds store the manager (id and name) and tell the manager', async () => {
      const { service, prisma, mail, notifications } = withManager();
      mail.managerFor.mockResolvedValue({ id: 'mgr-1', name: 'Mira Testname' });
      expect(await service.create(EMPLOYEE, { kind: 'NEW', title: 'Kit', items: [{ assetType: 'Laptop' }] })).toMatchObject({ nextStep: 'MANAGER' });
      expect(mail.managerFor).toHaveBeenCalledWith('emp-1');
      expect(prisma.assetRequest.create.mock.calls[0][0].data).toMatchObject({ managerId: 'mgr-1', managerName: 'Mira Testname', managerRemark: null });
      expect(notifications.sendNotification).toHaveBeenCalledWith('mgr-1', 'assetForm', expect.objectContaining({ dedupeKey: 'asset-ticket-manager:req-1', link: '/my-assets?tab=waiting' }));
    });

    it('no usable manager (none, the requester, or inactive: managerFor gives null): straight to HR, recorded on the request', async () => {
      const { service, prisma, notifications } = withManager();
      prisma.user.findFirst.mockResolvedValue({ id: 'u-9', name: 'Person One' });
      await service.create(EMPLOYEE, { kind: 'TRANSFER', title: 'Give', items: [{ assetId: 'a1' }], transferToUserId: 'u-9' });
      expect(prisma.assetRequest.create.mock.calls[0][0].data).toMatchObject({ managerId: null, managerRemark: NO_MANAGER_REMARK });
      expect(notifications.sendNotification).not.toHaveBeenCalled();
    });

    it('HR-only kinds (return, repair, lost) never look up a manager', async () => {
      const { service, prisma, mail } = withManager();
      await service.create(EMPLOYEE, { kind: 'REPAIR', title: 'Fix', items: [{ assetId: 'a1', problem: 'Screen' }] });
      expect(mail.managerFor).not.toHaveBeenCalled();
      expect(prisma.assetRequest.create.mock.calls[0][0].data).toMatchObject({ managerId: null, managerRemark: null });
    });
  });

  describe('POST /asset-tickets/:id/manager-decision', () => {
    it('404 when the request does not exist', async () => {
      const { service, prisma } = withManager();
      prisma.assetRequest.findUnique.mockResolvedValue(null);
      await expect(service.managerDecision(MANAGER, 'nope', { decision: 'APPROVED' })).rejects.toBeInstanceOf(NotFoundException);
    });

    it('403 for anyone but the stored manager or an admin: the requester, HR staff on an ordinary role and other managers; nothing written', async () => {
      const { service, prisma } = withManager();
      prisma.assetRequest.findUnique.mockResolvedValue(waiting);
      for (const who of [EMPLOYEE, HR_STAFF, { id: 'mgr-2', role: { name: 'MANAGER' } }, {}]) {
        await expect(service.managerDecision(who, 'req-1', { decision: 'APPROVED', reason: 'Manager is on leave' })).rejects.toBeInstanceOf(ForbiddenException);
      }
      // HR is told clearly that it cannot skip the manager step.
      await expect(service.managerDecision(HR_STAFF, 'req-1', { decision: 'APPROVED', reason: 'x' })).rejects.toThrow(/HR cannot skip the manager step/);
      expect(prisma.assetRequest.updateMany).not.toHaveBeenCalled();
      expect(prisma.assetAuditEvent.create).not.toHaveBeenCalled();
    });

    describe('an admin on behalf of the manager (owner default rule, 8 Dec 2026)', () => {
      const SUPER = { id: 'sa-1', name: 'Sam Testadmin', role: { name: 'SUPER_ADMIN' } };
      const withAdmin = () => {
        const s = withManager();
        const people = s.prisma.user.findUnique.getMockImplementation();
        s.prisma.user.findUnique.mockImplementation((args: any) => (args.where.id === 'sa-1' ? Promise.resolve({ id: 'sa-1', name: 'Sam Testadmin' }) : people(args)));
        s.prisma.assetRequest.findUnique.mockResolvedValue(waiting);
        return s;
      };

      it('400 without a reason (missing, blank) or with one over 500 characters; nothing written', async () => {
        const { service, prisma } = withAdmin();
        for (const body of [{ decision: 'APPROVED' }, { decision: 'APPROVED', reason: '   ' }, { decision: 'REJECTED', reason: 'x'.repeat(501) }]) {
          await expect(service.managerDecision(SUPER, 'req-1', body)).rejects.toBeInstanceOf(BadRequestException);
        }
        await expect(service.managerDecision(HR, 'req-1', { decision: 'APPROVED' })).rejects.toThrow(/reason/);
        expect(prisma.assetRequest.updateMany).not.toHaveBeenCalled();
      });

      it('approve on behalf: the note says who for whom and why, the manager stays the manager, the audit event carries the on-behalf details', async () => {
        const { service, prisma, notifications } = withAdmin();
        await service.managerDecision(SUPER, 'req-1', { decision: 'APPROVED', reason: '  Manager on long leave  ', note: 'Urgent kit' });
        const claim = prisma.assetRequest.updateMany.mock.calls[0][0];
        expect(claim.where).toEqual({ id: 'req-1', managerId: 'mgr-1', managerDecision: null, decision: null, cancelledAt: null, status: 'SUBMITTED' });
        expect(claim.data).toMatchObject({
          managerDecision: 'APPROVED', managerName: 'Mira Testname',
          managerNote: 'Approved by Sam Testadmin on behalf of manager Mira Testname. Reason: Manager on long leave. Note: Urgent kit',
        });
        const audit = prisma.assetAuditEvent.create.mock.calls[0][0].data;
        expect(audit).toMatchObject({
          actorId: 'sa-1', actorName: 'Sam Testadmin', entityType: 'REQUEST', entityId: 'req-1', action: 'MANAGER_APPROVED',
          metadata: { requestCode: 'TKT-101', onBehalfOfManagerId: 'mgr-1', onBehalfOfManagerName: 'Mira Testname', reason: 'Manager on long leave' },
        });
        expect(prisma.ticketHistory.create).toHaveBeenCalledWith({ data: expect.objectContaining({ newValue: 'APPROVED', changedById: 'sa-1' }) });
        // The employee, HR and the manager are told; the manager learns someone decided for them.
        expect(notifications.sendNotification).toHaveBeenCalledWith('emp-1', 'assetForm', expect.objectContaining({ title: expect.stringContaining('on behalf of Mira Testname') }));
        expect(notifications.sendNotification).toHaveBeenCalledWith('mgr-1', 'assetForm', expect.objectContaining({ dedupeKey: 'asset-ticket-manager-on-behalf:req-1' }));
        expect(notifications.sendNotification).toHaveBeenCalledWith('hr-1', 'assetForm', expect.objectContaining({ dedupeKey: 'asset-ticket-manager-approved:req-1:hr-1' }));
      });

      it('reject on behalf (ADMIN role): ends the request as Not approved and closes the ticket, like the manager', async () => {
        const { service, prisma } = withAdmin();
        await service.managerDecision(HR, 'req-1', { decision: 'REJECTED', reason: 'Duplicate of TKT-100' });
        expect(prisma.assetRequest.updateMany.mock.calls[0][0].data).toMatchObject({
          managerDecision: 'REJECTED', status: 'REJECTED', managerName: 'Mira Testname',
          managerNote: 'Not approved by Hema Testname on behalf of manager Mira Testname. Reason: Duplicate of TKT-100',
        });
        expect(prisma.assetAuditEvent.create.mock.calls[0][0].data).toMatchObject({ action: 'MANAGER_REJECTED', metadata: { onBehalfOfManagerId: 'mgr-1', reason: 'Duplicate of TKT-100' } });
        expect(prisma.ticket.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 't-1' }, data: expect.objectContaining({ status: 'CLOSED' }) }));
      });

      it('the manager path is unchanged: no reason needed, nothing about on behalf', async () => {
        const { service, prisma } = withAdmin();
        await service.managerDecision(MANAGER, 'req-1', { decision: 'APPROVED' });
        expect(prisma.assetRequest.updateMany.mock.calls[0][0].data.managerNote).toBeNull();
        expect(prisma.assetAuditEvent.create.mock.calls[0][0].data.metadata).toEqual({ requestCode: 'TKT-101' });
      });

      it('409 the same way once it no longer waits for the manager', async () => {
        const { service, prisma } = withAdmin();
        prisma.assetRequest.findUnique.mockResolvedValue({ ...waiting, managerDecision: 'APPROVED' });
        await expect(service.managerDecision(SUPER, 'req-1', { decision: 'APPROVED', reason: 'x' })).rejects.toBeInstanceOf(ConflictException);
        prisma.assetRequest.findUnique.mockResolvedValue({ ...waiting, managerId: null });
        await expect(service.managerDecision(SUPER, 'req-1', { decision: 'APPROVED', reason: 'x' })).rejects.toBeInstanceOf(ConflictException);
        expect(prisma.assetRequest.updateMany).not.toHaveBeenCalled();
      });
    });

    it('409 for a second decision, a cancelled request, an HR-decided one, or a kind without the manager step', async () => {
      const { service, prisma } = withManager();
      for (const over of [{ managerDecision: 'APPROVED' }, { cancelledAt: new Date() }, { decision: 'ACCEPTED' }, { status: 'REJECTED' }, { requestType: 'ASSET_RETURN' }]) {
        prisma.assetRequest.findUnique.mockResolvedValue({ ...waiting, ...over });
        await expect(service.managerDecision(MANAGER, 'req-1', { decision: 'APPROVED' })).rejects.toBeInstanceOf(ConflictException);
      }
      expect(prisma.assetRequest.updateMany).not.toHaveBeenCalled();
    });

    it('409 when another decision or a cancel wins the race (the claim matches nothing)', async () => {
      const { service, prisma } = withManager();
      prisma.assetRequest.findUnique.mockResolvedValue(waiting);
      prisma.assetRequest.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.managerDecision(MANAGER, 'req-1', { decision: 'APPROVED' })).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.ticketHistory.create).not.toHaveBeenCalled();
    });

    it('approve: claimed once, logged, the employee and HR told; it is with HR now', async () => {
      const { service, prisma, notifications } = withManager();
      prisma.assetRequest.findUnique.mockResolvedValue(waiting);
      await service.managerDecision(MANAGER, 'req-1', { decision: 'APPROVED', note: 'Fine by me' });
      const claim = prisma.assetRequest.updateMany.mock.calls[0][0];
      expect(claim.where).toEqual({ id: 'req-1', managerId: 'mgr-1', managerDecision: null, decision: null, cancelledAt: null, status: 'SUBMITTED' });
      expect(claim.data).toMatchObject({ managerDecision: 'APPROVED', managerNote: 'Fine by me', managerName: 'Mira Testname' });
      expect(claim.data.managerDecidedAt).toBeInstanceOf(Date);
      expect(claim.data.status).toBeUndefined();
      expect(prisma.ticketHistory.create).toHaveBeenCalledWith({ data: { ticketId: 't-1', field: 'managerDecision', oldValue: null, newValue: 'APPROVED', changedById: 'mgr-1' } });
      expect(prisma.assetAuditEvent.create.mock.calls[0][0].data).toMatchObject({ actorId: 'mgr-1', entityType: 'REQUEST', entityId: 'req-1', action: 'MANAGER_APPROVED', after: { managerDecision: 'APPROVED', managerNote: 'Fine by me' } });
      expect(prisma.ticket.update).not.toHaveBeenCalled();
      expect(notifications.sendNotification).toHaveBeenCalledWith('emp-1', 'assetForm', expect.objectContaining({ dedupeKey: 'asset-ticket-manager-decided:req-1' }));
      expect(notifications.sendNotification).toHaveBeenCalledWith('hr-1', 'assetForm', expect.objectContaining({ dedupeKey: 'asset-ticket-manager-approved:req-1:hr-1' }));
      expect(notifications.sendNotification.mock.calls.map((c: any[]) => c[0])).not.toContain('mgr-1');
    });

    it('reject: the request ends as Not approved with the note, the ticket closes, the employee is told', async () => {
      const { service, prisma, notifications } = withManager();
      prisma.assetRequest.findUnique.mockResolvedValue(waiting);
      await service.managerDecision(MANAGER, 'req-1', { decision: 'REJECTED', note: 'Use the spare one' });
      expect(prisma.assetRequest.updateMany.mock.calls[0][0].data).toMatchObject({ managerDecision: 'REJECTED', managerNote: 'Use the spare one', status: 'REJECTED' });
      expect(prisma.ticket.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 't-1' }, data: expect.objectContaining({ status: 'CLOSED' }) }));
      expect(notifications.sendNotification).toHaveBeenCalledWith('emp-1', 'assetForm', expect.objectContaining({ message: expect.stringContaining('Use the spare one') }));
    });
  });

  describe('HR and the employee around the manager step', () => {
    it('HR deciding before the manager gets 409 and writes nothing; also after the manager said no', async () => {
      const { service, prisma } = withManager();
      prisma.assetRequest.findUnique.mockResolvedValue(waiting);
      await expect(service.decide(HR, 'req-1', { decision: 'ACCEPTED' })).rejects.toThrow(/manager/);
      await expect(service.decide(HR, 'req-1', { decision: 'ACCEPTED' })).rejects.toBeInstanceOf(ConflictException);
      prisma.assetRequest.findUnique.mockResolvedValue({ ...waiting, managerDecision: 'REJECTED', status: 'REJECTED' });
      await expect(service.decide(HR, 'req-1', { decision: 'ACCEPTED' })).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.assetRequest.updateMany).not.toHaveBeenCalled();
    });

    it('HR decides once the manager approved; the claim refuses a request the manager has not approved', async () => {
      const { service, prisma } = withManager();
      prisma.assetRequest.findUnique.mockResolvedValue({ ...waiting, managerDecision: 'APPROVED' });
      await service.decide(HR, 'req-1', { decision: 'ACCEPTED' });
      expect(prisma.assetRequest.updateMany.mock.calls[0][0].where).toEqual({ id: 'req-1', decision: null, cancelledAt: null, OR: [{ managerId: null }, { managerDecision: 'APPROVED' }] });
    });

    it('the employee can still cancel while it waits for the manager, and the manager is told too', async () => {
      const { service, prisma, notifications } = withManager();
      prisma.assetRequest.findUnique.mockResolvedValue(waiting);
      await service.cancel(EMPLOYEE, 'req-1', { reason: 'Got one' });
      expect(prisma.assetRequest.updateMany.mock.calls[0][0].where).toEqual({ id: 'req-1', decision: null, cancelledAt: null, OR: [{ managerDecision: null }, { managerDecision: 'APPROVED' }] });
      expect(notifications.sendNotification.mock.calls.map((c: any[]) => c[0])).toEqual(expect.arrayContaining(['hr-1', 'mgr-1']));
    });

    it('a request the manager did not approve cannot be cancelled (409)', async () => {
      const { service, prisma } = withManager();
      prisma.assetRequest.findUnique.mockResolvedValue({ ...waiting, managerDecision: 'REJECTED', status: 'REJECTED' });
      await expect(service.cancel(EMPLOYEE, 'req-1', { reason: 'x' })).rejects.toBeInstanceOf(ConflictException);
    });

    it('forTicket: only the stored manager may decide; HR may not while it waits', async () => {
      const { service, prisma, mail } = withManager();
      prisma.assetRequest.findUnique.mockResolvedValue(waiting);
      mail.handlers.mockResolvedValue([HR]);
      expect(await service.forTicket(MANAGER, 't-1')).toMatchObject({ canManagerDecide: true, canDecide: false, canCancel: false, manager: { name: 'Mira Testname', decision: null, skipped: false } });
      expect(await service.forTicket(HR, 't-1')).toMatchObject({ canManagerDecide: false, canDecide: false });
      expect(await service.forTicket(EMPLOYEE, 't-1')).toMatchObject({ canManagerDecide: false, canCancel: true });
    });

    it('GET manager-pending: only requests waiting for me (the id comes from the token, never the client)', async () => {
      const { service, prisma } = withManager();
      prisma.assetRequest.findMany = jest.fn().mockResolvedValue([{ ...waiting, requiredByDate: null, transferToUserId: null, reason: 'Why: Work needs it' }]);
      const rows = await service.managerPending(MANAGER);
      expect(prisma.assetRequest.findMany.mock.calls[0][0].where).toEqual({ managerId: 'mgr-1', managerDecision: null, decision: null, cancelledAt: null, status: 'SUBMITTED', ticketId: { not: null } });
      expect(rows).toEqual([expect.objectContaining({ id: 'req-1', ticketId: 't-1', code: 'TKT-101', kindLabel: 'New asset', requester: 'Asha Testname', items: ['Laptop'] })]);
      await expect(service.managerPending({})).resolves.toEqual([]);
    });

    it('HR reminders skip requests still waiting for the manager', async () => {
      const { service, prisma, mail } = withManager();
      mail.canSend = true;
      mail.hrReminder = jest.fn().mockResolvedValue(true);
      prisma.assetRequest.findMany = jest.fn().mockResolvedValue([{ ...waiting, createdAt: new Date('2026-11-18T05:00:00Z'), hrReminderCount: 0, hrLastReminderAt: null }]);
      prisma.ticket.findMany = jest.fn().mockResolvedValue([]);
      expect(await service.sendHrReminders(new Date('2026-11-20T04:30:00Z'))).toEqual({ emails: 0, tickets: 0 });
      expect(prisma.assetRequest.findMany.mock.calls[0][0].where.OR).toEqual([{ managerId: null }, { managerDecision: 'APPROVED' }]);
    });
  });

  describe('who the manager is (AssetMailService.managerFor)', () => {
    const mailWith = (chain: any[], users: Record<string, any>) => {
      const prisma: any = {
        user: {
          findUnique: jest.fn().mockResolvedValue({ reportingManager: null, departmentId: null }),
          findFirst: jest.fn(({ where }: any) => Promise.resolve(where.id && users[where.id] && users[where.id].isActive === where.isActive ? users[where.id] : null)),
        },
        managerDeptAccess: { findFirst: jest.fn().mockResolvedValue(null) },
      };
      const hierarchy: any = { resolveApproverChainFor: jest.fn().mockResolvedValue(chain) };
      return new AssetMailService(prisma, {} as any, hierarchy, { get: () => undefined } as any);
    };
    it('the MANAGER tier of the reporting hierarchy (the chain leave approval uses), never the team lead', async () => {
      const mail = mailWith([{ id: 'tl-1', name: 'Tara', tier: 'TEAM_LEAD' }, { id: 'mgr-1', name: 'Mira', tier: 'MANAGER' }], { 'mgr-1': { id: 'mgr-1', name: ' Mira Testname ', isActive: true } });
      expect(await mail.managerFor('emp-1')).toEqual({ id: 'mgr-1', name: 'Mira Testname' });
    });
    it('null when there is none, it is the requester, or the person is inactive', async () => {
      expect(await mailWith([], {}).managerFor('emp-1')).toBeNull();
      expect(await mailWith([{ id: 'emp-1', name: 'Me', tier: 'MANAGER' }], { 'emp-1': { id: 'emp-1', name: 'Me', isActive: true } }).managerFor('emp-1')).toBeNull();
      expect(await mailWith([{ id: 'mgr-1', name: 'Mira', tier: 'MANAGER' }], { 'mgr-1': { id: 'mgr-1', name: 'Mira', isActive: false } }).managerFor('emp-1')).toBeNull();
    });
  });

  describe('controller and DTO', () => {
    it('no token gets 401: every route sits behind the class-level JwtAuthGuard', () => {
      expect(Reflect.getMetadata(GUARDS_METADATA, AssetTicketsController)).toEqual([JwtAuthGuard]);
      expect(typeof (AssetTicketsController.prototype as any).managerDecision).toBe('function');
      expect(typeof (AssetTicketsController.prototype as any).managerPending).toBe('function');
    });
    it('the body allows only APPROVED or REJECTED and a short note; nothing else', () => {
      const errors = (body: any) => validateSync(plainToInstance(ManagerDecisionDto, body), { whitelist: true, forbidNonWhitelisted: true });
      expect(errors({ decision: 'APPROVED' })).toHaveLength(0);
      expect(errors({ decision: 'REJECTED', note: 'Use the spare one' })).toHaveLength(0);
      expect(errors({ decision: 'ACCEPTED' })).not.toHaveLength(0);
      expect(errors({ decision: 'APPROVED', note: 'x'.repeat(1001) })).not.toHaveLength(0);
      expect(errors({ decision: 'APPROVED', managerId: 'mgr-9' })).not.toHaveLength(0);
      // On behalf of the manager (admins): a reason of at most 500 characters.
      expect(errors({ decision: 'APPROVED', reason: 'Manager on leave' })).toHaveLength(0);
      expect(errors({ decision: 'APPROVED', reason: 'x'.repeat(501) })).not.toHaveLength(0);
    });
  });
});
