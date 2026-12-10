import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { MeetingV2Service } from '../../src/modules/platform/workday/meeting-v2.service';

/**
 * Meeting v2 rules: who may start which type, who can be invited, and who
 * approves. Prisma, the hierarchy, notifications and the workday are doubles.
 */
const user = (id: string, role: string, departmentId: string | null = 'd1') => ({
  id, name: id.toUpperCase(), role: { name: role }, departmentId, department: departmentId ? { id: departmentId, name: departmentId } : null, managedDepts: [], isActive: true,
});

// Who approves (owner, 9 Dec 2026) is worked out by HierarchyApprovalService.resolveMeetingApprovers
// (see meeting-approver-chain.spec.ts); here it is a double that answers "head".
const LINE = [{ id: 'head', name: 'HEAD', tier: 'MANAGER' }];

function build(people: any[], chain: any[] = [{ id: 'tl', name: 'TL', tier: 'TEAM_LEAD' }, { id: 'mgr', name: 'MGR', tier: 'MANAGER' }, { id: 'adm', name: 'ADM', tier: 'ADMIN' }], meetingChain: any[] = LINE) {
  const chainPeople = [...chain, ...meetingChain].map((candidate) => user(candidate.id, candidate.tier === 'ADMIN' ? 'ADMIN' : candidate.tier, candidate.tier === 'ADMIN' ? null : 'd1'));
  const allPeople = [...people, ...chainPeople.filter((candidate) => !people.some((person) => person.id === candidate.id))];
  const byId = new Map(allPeople.map((p) => [p.id, p]));
  const created: any[] = [];
  const prisma: any = {
    user: {
      findUnique: jest.fn(async ({ where }) => byId.get(where.id) ?? null),
      findMany: jest.fn(async ({ where }) => where?.id?.in
        ? where.id.in.map((id: string) => byId.get(id)).filter(Boolean)
        : where?.role?.name?.in
          ? allPeople.filter((person) => where.role.name.in.includes(person.role.name))
          : []),
    },
    leaveRequest: { findMany: jest.fn(async () => []) },
    breakLog: { findMany: jest.fn(async () => []), update: jest.fn(async () => ({})) },
    meeting: {
      create: jest.fn(async ({ data }) => { created.push(data); return { id: 'm1', ...data }; }),
      findUnique: jest.fn(async () => ({ id: 'm1', topic: 'x', meetingType: 'CUSTOM', approverIds: created[0]?.approverIds ?? [], participants: [], organizerId: 'me', organizerNameSnapshot: 'ME' })),
      update: jest.fn(async ({ data }) => data),
      updateMany: jest.fn(async () => ({ count: 1 })),
      delete: jest.fn(async () => ({})),
    },
    notification: { updateMany: jest.fn(async () => ({ count: 0 })) },
    meetingApprovalResponse: {
      findUnique: jest.fn(async () => null),
      updateMany: jest.fn(async () => ({ count: 1 })),
      count: jest.fn(async () => 0),
    },
  };
  prisma.$transaction = jest.fn(async (work: any) => typeof work === 'function' ? work(prisma) : Promise.all(work));
  const hierarchy: any = {
    resolveApproverChainFor: jest.fn(async () => chain),
    resolveMeetingApprovers: jest.fn(async () => meetingChain),
    // Picked by hand: only the double's "above me" people.
    canApproveMeetingOf: jest.fn(async (_organizer: string, candidate: string) => ['head', 'adm', 'mgr'].includes(candidate)),
    effectiveRank: jest.fn(async () => 1),
  };
  const notifications: any = { create: jest.fn(async () => ({})) };
  const workday: any = { startBreak: jest.fn(async () => ({ breakLog: { id: 'b1' } })) };
  const service = new MeetingV2Service(prisma, hierarchy, notifications, workday);
  return { service, prisma, created, workday, notifications, hierarchy };
}

describe('MeetingV2Service.start', () => {
  it("sends an employee's planned meeting to their Department Head", async () => {
    const { service, created } = build([user('me', 'EMPLOYEE'), user('p1', 'EMPLOYEE')]);
    await service.start('me', { agenda: 'Sprint sync', type: 'INTERNAL', participantIds: ['p1'] });
    expect(created[0].isDepartmental).toBe(true);
    expect(created[0].approverIds).toEqual(['head']);
    expect(created[0].participants.create.map((p: any) => [p.userId, p.status])).toEqual([['me', 'ACCEPTED'], ['p1', 'INVITED']]);
  });

  it('asks the meeting rule about everyone in the meeting', async () => {
    const { service, hierarchy } = build([user('me', 'EMPLOYEE'), user('p1', 'EMPLOYEE'), user('p2', 'EMPLOYEE')]);
    await service.start('me', { agenda: 'Sync', type: 'INTERNAL', participantIds: ['p1', 'p2'] });
    expect(hierarchy.resolveMeetingApprovers).toHaveBeenCalledWith('me', ['p1', 'p2']);
  });

  it('accepts approvers changed by hand when each is above the organizer', async () => {
    const { service, created } = build([user('me', 'EMPLOYEE'), user('p1', 'EMPLOYEE')]);
    await service.start('me', { agenda: 'Sync', type: 'INTERNAL', participantIds: ['p1'], approverIds: ['head', 'adm'] });
    expect(created[0].approverIds).toEqual(['head', 'adm']);
  });

  it('refuses a hand-picked approver who is not above the organizer', async () => {
    const { service } = build([user('me', 'EMPLOYEE'), user('p1', 'EMPLOYEE')]);
    await expect(service.start('me', { agenda: 'Sync', type: 'INTERNAL', participantIds: ['p1'], approverIds: ['p1'] })).rejects.toThrow('Choose approvers above you');
  });

  it('a client meeting keeps the client name and goes to the rule\'s approver', async () => {
    const { service, created } = build([user('me', 'EMPLOYEE')]);
    await service.start('me', { agenda: 'Kickoff', type: 'EXTERNAL', clientName: 'Acme' });
    expect(created[0].approverIds).toEqual(['head']);
    expect(created[0].clientName).toBe('Acme');
  });

  it('allows a one-on-one with anyone: another department or a Super Admin (owner, 10 Dec 2026)', async () => {
    const other = build([user('me', 'EMPLOYEE', 'd1'), user('p1', 'EMPLOYEE', 'd2')]);
    await other.service.start('me', { agenda: 'Chat', type: 'ONE_ON_ONE', participantIds: ['p1'] });
    expect(other.created).toHaveLength(1);
    const top = build([user('me', 'EMPLOYEE', 'd1'), user('ceo', 'SUPER_ADMIN', 'd2')]);
    await top.service.start('me', { agenda: 'Career chat', type: 'ONE_ON_ONE', participantIds: ['ceo'] });
    expect(top.created).toHaveLength(1);
  });

  it('rejects a one-on-one with more than one person', async () => {
    const { service } = build([user('me', 'EMPLOYEE'), user('p1', 'EMPLOYEE'), user('p2', 'EMPLOYEE')]);
    await expect(service.start('me', { agenda: 'Chat', type: 'ONE_ON_ONE', participantIds: ['p1', 'p2'] })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses people who are already in a meeting', async () => {
    const { service, prisma } = build([user('me', 'TEAM_LEAD'), user('p1', 'EMPLOYEE')]);
    prisma.breakLog.findMany.mockResolvedValue([{ userId: 'p1' }]);
    await expect(service.start('me', { agenda: 'Sync', type: 'INTERNAL', participantIds: ['p1'] })).rejects.toBeInstanceOf(ConflictException);
  });

  it('removes the meeting again if work could not be paused', async () => {
    const { service, prisma, workday } = build([user('me', 'TEAM_LEAD'), user('p1', 'EMPLOYEE')]);
    workday.startBreak.mockRejectedValue(new ForbiddenException('No active working session'));
    await expect(service.start('me', { agenda: 'Sync', type: 'INTERNAL', participantIds: ['p1'] })).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.meeting.delete).toHaveBeenCalled();
  });

  it('notifies every invited collaborator', async () => {
    const { service, notifications } = build([user('me', 'TEAM_LEAD'), user('p1', 'EMPLOYEE'), user('p2', 'EMPLOYEE')]);
    await service.start('me', { agenda: 'Sync', type: 'INTERNAL', participantIds: ['p1', 'p2'] });
    expect(notifications.create.mock.calls.filter((c: any[]) => c[1] === 'Meeting invite').map((c: any[]) => c[0]).sort()).toEqual(['p1', 'p2']);
  });

  it('notifies required approvers as soon as the meeting starts', async () => {
    const { service, notifications } = build([user('me', 'EMPLOYEE'), user('p1', 'EMPLOYEE')]);
    await service.start('me', { agenda: 'Sync', type: 'INTERNAL', participantIds: ['p1'] });
    expect(notifications.create).toHaveBeenCalledWith(
      'head',
      'Meeting started — validation will be needed',
      expect.stringContaining('You will be asked to validate'),
      expect.anything(),
      '/dashboard',
      'm1',
      'Meeting',
    );
  });

  it('the first approval decides, even with other approvers still listed', async () => {
    const { service, prisma } = build([user('me', 'EMPLOYEE'), user('tl-a', 'TEAM_LEAD'), user('tl-b', 'TEAM_LEAD', 'd2')], []);
    prisma.meeting.findUnique.mockResolvedValue({
      id: 'm1', topic: 'A and B sync', organizerId: 'me', approverIds: ['tl-a', 'tl-b'], approvalStatus: 'PENDING', status: 'COMPLETED',
    });
    prisma.meetingApprovalResponse.findUnique.mockResolvedValue({ id: 'r1', meetingId: 'm1', approverId: 'tl-a', status: 'PENDING' });
    await expect(service.decide('tl-a', 'm1', true)).resolves.toEqual({ approvalStatus: 'APPROVED' });
    expect(prisma.meeting.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'm1', approvalStatus: 'PENDING' },
      data: expect.objectContaining({ approvalStatus: 'APPROVED', decidedById: 'tl-a' }),
    }));
  });

  it("once decided, the other approvers' waiting notices are closed and the organizer is told who decided", async () => {
    const { service, prisma, notifications } = build([user('me', 'EMPLOYEE'), user('tl-a', 'TEAM_LEAD')], []);
    prisma.meeting.findUnique.mockResolvedValue({ id: 'm1', topic: 'Sync', organizerId: 'me', approverIds: ['tl-a', 'tl-b'], approvalStatus: 'PENDING', status: 'COMPLETED' });
    prisma.meetingApprovalResponse.findUnique.mockResolvedValue({ id: 'r1', meetingId: 'm1', approverId: 'tl-a', status: 'PENDING' });
    await service.decide('tl-a', 'm1', true);
    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ entityType: 'Meeting', entityId: 'm1', isRead: false, userId: { not: 'tl-a' } }),
      data: { isRead: true },
    });
    expect(notifications.create).toHaveBeenCalledWith('me', 'Meeting approved', expect.stringContaining('approved by TL-A'), expect.anything(), '/dashboard', 'm1', 'Meeting');
  });

  it('the first rejection decides too', async () => {
    const { service, prisma } = build([user('me', 'EMPLOYEE'), user('tl-a', 'TEAM_LEAD')], []);
    prisma.meeting.findUnique.mockResolvedValue({ id: 'm1', topic: 'x', organizerId: 'me', approverIds: ['tl-a', 'tl-b'], approvalStatus: 'PENDING', status: 'COMPLETED' });
    prisma.meetingApprovalResponse.findUnique.mockResolvedValue({ id: 'r1', meetingId: 'm1', approverId: 'tl-a', status: 'PENDING' });
    await expect(service.decide('tl-a', 'm1', false)).resolves.toEqual({ approvalStatus: 'REJECTED' });
  });

  it('a second approver arriving after the decision is told it is already decided', async () => {
    const { service, prisma } = build([user('me', 'EMPLOYEE'), user('tl-b', 'TEAM_LEAD')], []);
    prisma.meeting.findUnique.mockResolvedValue({ id: 'm1', topic: 'x', organizerId: 'me', approverIds: ['tl-a', 'tl-b'], approvalStatus: 'PENDING', status: 'COMPLETED' });
    prisma.meetingApprovalResponse.findUnique.mockResolvedValue({ id: 'r2', meetingId: 'm1', approverId: 'tl-b', status: 'PENDING' });
    prisma.meeting.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.decide('tl-b', 'm1', true)).rejects.toBeInstanceOf(ConflictException);
  });

  it('nobody approves their own meeting, not even a Super Admin', async () => {
    const { service, prisma } = build([user('me', 'SUPER_ADMIN')], []);
    prisma.meeting.findUnique.mockResolvedValue({ id: 'm1', topic: 'x', organizerId: 'me', approverIds: ['me'], approvalStatus: 'PENDING', status: 'COMPLETED' });
    await expect(service.decide('me', 'm1', true)).rejects.toBeInstanceOf(ForbiddenException);
  });

});

describe('MeetingV2Service.myNotes (Quick access › Meeting notes)', () => {
  it('lists the notes of meetings I ran or joined, plus an unfilled quick meeting, newest first', async () => {
    const { service, prisma } = build([user('me', 'EMPLOYEE')], []);
    prisma.meeting.findMany = jest.fn(async () => [
      { id: 'm2', topic: 'Sprint sync', kind: 'PLANNED', status: 'COMPLETED', notes: 'Ship Friday', startedAt: new Date('2026-12-09T05:00:00Z'), endedAt: null, createdAt: new Date(), ticketId: 't2', organizerNameSnapshot: 'Boss' },
    ]);
    prisma.breakLog.findMany = jest.fn(async () => [{ id: 'b1', note: 'Call notes', startAt: new Date('2026-12-09T06:00:00Z'), endAt: null }]);
    const notes = await service.myNotes('me');
    expect(notes.map((n: any) => [n.id, n.agenda, n.notes])).toEqual([
      ['break:b1', 'Quick meeting (details not filled in yet)', 'Call notes'],
      ['m2', 'Sprint sync', 'Ship Friday'],
    ]);
    const where = (prisma.meeting.findMany as jest.Mock).mock.calls[0][0].where;
    expect(where.OR).toEqual(expect.arrayContaining([{ organizerId: 'me' }]));
    expect((prisma.breakLog.findMany as jest.Mock).mock.calls[0][0].where).toEqual(expect.objectContaining({ userId: 'me', meetingId: null }));
  });
});
