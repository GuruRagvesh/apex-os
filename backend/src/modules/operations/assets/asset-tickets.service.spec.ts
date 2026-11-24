import { ConflictException, ForbiddenException } from '@nestjs/common';
import { AssetTicketsService } from './asset-tickets.service';

const HR = { id: 'hr-1', name: 'Shubham Suryawanshi', email: 'hr@example.test', departmentId: 'dept-hr', role: { name: 'ADMIN' } };
const EMPLOYEE = { id: 'emp-1', name: 'Shama', role: { name: 'EMPLOYEE' } };

function setup() {
  const prisma: any = {
    user: { findUnique: jest.fn() },
    assetType: { findMany: jest.fn().mockResolvedValue([{ name: 'Laptop' }, { name: 'Mouse' }, { name: 'Monitor' }]) },
    assetRequest: { create: jest.fn().mockResolvedValue({ id: 'req-1' }), findUnique: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    assetForm: { findMany: jest.fn().mockResolvedValue([]) },
    ticket: { delete: jest.fn().mockResolvedValue({}), findUnique: jest.fn(), update: jest.fn() },
    ticketHistory: { create: jest.fn().mockResolvedValue({}) },
  };
  const tickets: any = {
    create: jest.fn().mockResolvedValue({ id: 't-1', ticketId: 'TKT-101' }),
    findOne: jest.fn().mockResolvedValue({ id: 't-1' }),
    update: jest.fn().mockResolvedValue({}),
  };
  const assets: any = { listUserAllocations: jest.fn().mockResolvedValue([{ asset: { id: 'a1', assetCode: 'L-36', status: 'ALLOCATED', brandModel: 'Lenovo', assetType: { name: 'Laptop' } } }]) };
  const mail: any = { handlers: jest.fn().mockResolvedValue([HR]), ticketRaised: jest.fn().mockResolvedValue(undefined) };
  const notifications: any = { sendNotification: jest.fn().mockResolvedValue({}) };
  prisma.user.findUnique.mockImplementation(({ where }: any) => Promise.resolve(where.id === 'hr-1' ? HR : { id: 'emp-1', name: 'Shama ', departmentId: 'dept-ai', department: { name: 'AI and R&D' }, workLocation: 'Pune HQ', reportingManager: null, isActive: true }));
  return { prisma, tickets, assets, mail, notifications, service: new AssetTicketsService(prisma, tickets, assets, mail, notifications) };
}

describe('AssetTicketsService.create', () => {
  it('raises a Help ticket to the HR handler, with no due date, and stores the asset details', async () => {
    const { service, tickets, prisma, mail } = setup();
    const result = await service.create(EMPLOYEE, { kind: 'NEW', title: 'Joining kit', items: [{ assetType: 'Laptop' }, { assetType: 'Mouse', quantity: 2 }] });

    expect(result).toEqual({ ticketId: 't-1', ticketCode: 'TKT-101' });
    const [ticketData, creatorId] = tickets.create.mock.calls[0];
    expect(creatorId).toBe('emp-1');
    expect(ticketData).toMatchObject({ type: 'HELP', category: 'HR', title: 'Joining kit', departmentId: 'dept-ai', targetDepartmentId: 'dept-hr', assignedToId: 'hr-1', assigneeIds: ['hr-1'] });
    expect(ticketData.dueDate).toBeUndefined();
    expect(prisma.assetRequest.create.mock.calls[0][0].data).toMatchObject({ requestCode: 'TKT-101', requestType: 'ASSET_REQUEST', ticketId: 't-1', employeeId: 'emp-1', employeeName: 'Shama' });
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
    expect(prisma.assetRequest.updateMany.mock.calls[0][0].where).toEqual({ id: 'req-1', decision: null });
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
    id, ticketId: `t-${id}`, requestCode: `TKT-${id}`, requestType: 'ASSET_REQUEST', employeeName: 'Shama', requestedItems: [{ assetType: 'Laptop', quantity: 1 }],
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
