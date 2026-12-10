import { BadRequestException, ConflictException } from '@nestjs/common';
import { ApprovalState, TicketStatus } from '@prisma/client';
import { MeetingV2Service, QUICK_MEETING_RECORDED_SOURCE, QUICK_MEETING_SOURCE } from '../../src/modules/platform/workday/meeting-v2.service';
import { createMeetingTicket, meetingTicketDescription, syncMeetingTicketApproval } from '../../src/modules/platform/workday/meeting-tickets';

/**
 * Quick and planned meetings (agreed 2026-11-25):
 *  - Quick: two clicks pause work; details are asked on Resume, then one ticket
 *    for that person goes to their Team Lead (else Manager) for approval.
 *  - Planned: today's form, optionally starting later today; accepting a
 *    later meeting books it, and work pauses for everyone who accepted at the
 *    start time. One shared ticket when it ends.
 */
const user = (id: string, role: string, departmentId: string | null = 'd1') => ({
  id, name: id.toUpperCase(), role: { name: role }, departmentId, department: departmentId ? { id: departmentId, name: departmentId } : null, isActive: true,
});

const START = new Date('2026-11-25T05:00:00.000Z'); // 10:30 IST
const RESUMED = new Date('2026-11-25T05:40:00.000Z'); // 11:10 IST

function build(opts: { chain?: any[]; meetingChain?: any[]; away?: string[]; breakLog?: any; people?: any[]; existing?: any; otherBreaks?: Record<string, any> } = {}) {
  const created: any[] = [];
  const people = [user('me', 'EMPLOYEE'), user('p1', 'EMPLOYEE'), user('head', 'MANAGER'), user('boss', 'SUPER_ADMIN', null), ...(opts.people ?? [])];
  // Who approves is worked out by HierarchyApprovalService.resolveMeetingApprovers (owner, 9 Dec 2026;
  // see meeting-approver-chain.spec.ts); here it is a double.
  const meetingChain = opts.meetingChain ?? [{ id: 'head', name: 'HEAD', tier: 'MANAGER' }];
  const byId = new Map(people.map((p) => [p.id, p]));
  const chain = opts.chain ?? [{ id: 'tl', name: 'TL', tier: 'TEAM_LEAD' }, { id: 'mgr', name: 'MGR', tier: 'MANAGER' }];
  const meetings: any[] = [];
  const tickets: any[] = [];
  let breakLog = opts.breakLog === undefined
    ? { id: 'b1', userId: 'me', breakType: 'MEETING', source: QUICK_MEETING_SOURCE, meetingId: null, startAt: START, endAt: RESUMED }
    : opts.breakLog;
  const prisma: any = {
    user: {
      findUnique: jest.fn(async ({ where }) => byId.get(where.id) ?? null),
      findMany: jest.fn(async ({ where }) => where?.id?.in ? where.id.in.map((id: string) => byId.get(id)).filter(Boolean) : people),
    },
    leaveRequest: { findMany: jest.fn(async () => (opts.away ?? []).map((userId) => ({ userId }))) },
    breakLog: {
      // The organizer's quick meeting; other people's breaks come from opts.otherBreaks.
      findFirst: jest.fn(async ({ where }: any = {}) => {
        if (where?.userId && breakLog && where.userId !== breakLog.userId) return (opts.otherBreaks ?? {})[where.userId] ?? null;
        return breakLog;
      }),
      count: jest.fn(async () => 0),
      create: jest.fn(async ({ data }) => { created.push(data); return data; }),
      findMany: jest.fn(async () => (breakLog ? [breakLog] : [])),
      update: jest.fn(async ({ data }) => ({ ...breakLog, ...data })),
      updateMany: jest.fn(async ({ where, data }) => {
        if (!breakLog || breakLog.meetingId || breakLog.source !== where.source) return { count: 0 };
        breakLog = { ...breakLog, ...data };
        return { count: 1 };
      }),
    },
    meeting: {
      create: jest.fn(async ({ data }) => { const row = { id: `m${meetings.length + 1}`, ticketId: null, ...data }; meetings.push(row); return row; }),
      findUnique: jest.fn(async ({ where }) => meetings.find((m) => m.id === where.id) ?? null),
      findMany: jest.fn(async () => []),
      findFirst: jest.fn(async () => opts.existing ?? null),
      update: jest.fn(async ({ where, data }) => Object.assign(meetings.find((m) => m.id === where.id) ?? {}, data)),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    meetingParticipant: {
      update: jest.fn(async () => ({})), updateMany: jest.fn(async () => ({ count: 0 })), findMany: jest.fn(async () => []),
      create: jest.fn(async ({ data }) => data), upsert: jest.fn(async ({ create }) => create),
    },
    workSession: { findFirst: jest.fn(async () => ({ id: 's1', status: 'WORKING', breakLogs: [] })) },
    ticket: {
      create: jest.fn(async ({ data }) => { const row = { id: `t${tickets.length + 1}`, ...data }; tickets.push(row); return row; }),
      update: jest.fn(async ({ where, data }) => Object.assign(tickets.find((t) => t.id === where.id) ?? {}, data)),
    },
    notification: { updateMany: jest.fn(async () => ({ count: 0 })) },
    $queryRaw: jest.fn(async () => [{ max: 41 }]),
    $executeRaw: jest.fn(async () => 1),
  };
  prisma.$transaction = jest.fn(async (work: any) => typeof work === 'function' ? work(prisma) : Promise.all(work));
  const hierarchy: any = {
    resolveApproverChainFor: jest.fn(async () => chain),
    resolveMeetingApprovers: jest.fn(async () => meetingChain),
    canApproveMeetingOf: jest.fn(async (_organizer: string, candidate: string) => ['head', 'boss', 'tl', 'mgr'].includes(candidate)),
    effectiveRank: jest.fn(async () => 1),
  };
  const notifications: any = { create: jest.fn(async () => ({})) };
  const workday: any = {
    startBreak: jest.fn(async () => ({ breakLog: { id: 'b-new', startAt: START } })),
    endBreak: jest.fn(async () => ({})),
  };
  const service = new MeetingV2Service(prisma, hierarchy, notifications, workday);
  return { service, prisma, meetings, tickets, workday, notifications, hierarchy, created, getBreak: () => breakLog };
}

describe('Quick meeting', () => {
  it('starts in one call: work pauses as a meeting, with nothing to fill in yet', async () => {
    const { service, workday, prisma } = build();
    const result = await service.startQuick('me');
    expect(workday.startBreak).toHaveBeenCalledWith('me', { breakType: 'MEETING' });
    expect(prisma.breakLog.update).toHaveBeenCalledWith({ where: { id: 'b-new' }, data: { source: QUICK_MEETING_SOURCE } });
    expect(result.breakLogId).toBe('b-new');
  });

  it('lists quick meetings that came back without details', async () => {
    const { service, prisma } = build();
    await service.pendingQuick('me');
    expect(prisma.breakLog.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'me', breakType: 'MEETING', source: QUICK_MEETING_SOURCE, meetingId: null, endAt: { not: null } },
    }));
  });

  it('records the details, creates one ticket for the person and sends it to their Department Head', async () => {
    const { service, meetings, tickets, notifications, getBreak } = build();

    const result = await service.saveQuickDetails('me', 'b1', { agenda: 'Client call about invoice', type: 'EXTERNAL', participantIds: ['p1'] });

    expect(meetings[0]).toEqual(expect.objectContaining({ kind: 'QUICK', status: 'COMPLETED', approverIds: ['head'], approvalStatus: 'PENDING', startedAt: START, endedAt: RESUMED }));
    expect(getBreak()).toEqual(expect.objectContaining({ meetingId: 'm1', source: QUICK_MEETING_RECORDED_SOURCE, durationMinutes: 40 }));
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toEqual(expect.objectContaining({
      ticketId: 'TKT-042',
      title: 'Meeting: Client call about invoice',
      status: TicketStatus.DONE,
      approvalState: ApprovalState.PENDING,
      approverId: 'head',
      assignedToId: 'me',
    }));
    expect(tickets[0].assignees.create).toEqual([{ userId: 'me' }]);
    expect(tickets[0].description).toContain('With: P1');
    expect(notifications.create).toHaveBeenCalledWith('head', 'Quick meeting waiting for your approval', expect.stringContaining('40-minute'), expect.anything(), '/dashboard?meetingApproval=m1', 'm1', 'Meeting');
    expect(result).toEqual(expect.objectContaining({ ticketId: 't1', approverName: 'HEAD' }));
  });

  it('asks the meeting rule about everyone added to the quick meeting', async () => {
    const { service, hierarchy } = build();
    await service.saveQuickDetails('me', 'b1', { agenda: 'Urgent fix', type: 'INTERNAL', participantIds: ['p1'] });
    expect(hierarchy.resolveMeetingApprovers).toHaveBeenCalledWith('me', ['p1']);
  });

  it('records the meeting time in the day of someone added who was at work', async () => {
    const { service, created, prisma } = build();
    await service.saveQuickDetails('me', 'b1', { agenda: 'Urgent fix', type: 'INTERNAL', participantIds: ['p1'] });
    expect(created).toEqual([expect.objectContaining({ userId: 'p1', workSessionId: 's1', breakType: 'MEETING', meetingId: 'm1', startAt: START, endAt: RESUMED, durationMinutes: 40, source: QUICK_MEETING_RECORDED_SOURCE })]);
    expect(prisma.meetingParticipant.create).toHaveBeenCalledWith({ data: expect.objectContaining({ userId: 'p1', joinedAt: START, leftAt: RESUMED }) });
  });

  it('only names someone added who has other time recorded then (no double counting)', async () => {
    const { service, created, prisma } = build();
    prisma.breakLog.count.mockResolvedValue(1);
    await service.saveQuickDetails('me', 'b1', { agenda: 'Urgent fix', type: 'INTERNAL', participantIds: ['p1'] });
    expect(created).toEqual([]);
    expect(prisma.meetingParticipant.create).toHaveBeenCalledWith({ data: expect.objectContaining({ userId: 'p1', joinedAt: null }) });
  });

  it("joins an added person's own unfilled quick meeting at the same time, so there is one meeting", async () => {
    const own = { id: 'b-p1', userId: 'p1', breakType: 'MEETING', source: QUICK_MEETING_SOURCE, meetingId: null, startAt: START, endAt: RESUMED };
    const { service, prisma, created } = build({ otherBreaks: { p1: own } });
    await service.saveQuickDetails('me', 'b1', { agenda: 'Urgent fix', type: 'INTERNAL', participantIds: ['p1'] });
    expect(prisma.breakLog.update).toHaveBeenCalledWith({ where: { id: 'b-p1' }, data: { meetingId: 'm1', source: QUICK_MEETING_RECORDED_SOURCE } });
    expect(created).toEqual([]);
  });

  it('first to send wins: a second person filling the same meeting joins the first one', async () => {
    const existing = { id: 'm7', kind: 'QUICK', status: 'COMPLETED', organizerId: 'p1', organizerNameSnapshot: 'P1', ticketId: 't7', approvalStatus: 'PENDING', notes: null };
    const { service, meetings, getBreak, prisma } = build({ existing });
    const result = await service.saveQuickDetails('me', 'b1', { agenda: 'Same chat', type: 'INTERNAL', participantIds: ['p1'] });
    expect(result).toEqual(expect.objectContaining({ meetingId: 'm7', filledByName: 'P1' }));
    expect(meetings).toHaveLength(0);
    expect(getBreak()).toEqual(expect.objectContaining({ meetingId: 'm7', source: QUICK_MEETING_RECORDED_SOURCE }));
    expect(prisma.$executeRaw).toHaveBeenCalled();
  });

  it('keeps the notes typed during the meeting', async () => {
    const { service, meetings } = build({ breakLog: { id: 'b1', userId: 'me', breakType: 'MEETING', source: QUICK_MEETING_SOURCE, meetingId: null, startAt: START, endAt: RESUMED, note: 'Agreed the fix' } });
    await service.saveQuickDetails('me', 'b1', { agenda: 'Urgent fix', type: 'INTERNAL' });
    expect(meetings[0].notes).toBe('Agreed the fix');
  });

  it('records an earlier end when the meeting finished before Resume', async () => {
    const { service, meetings, getBreak } = build();
    const endedAt = new Date('2026-11-25T05:25:00.000Z');
    await service.saveQuickDetails('me', 'b1', { agenda: 'Quick sync', type: 'INTERNAL', endedAt: endedAt.toISOString() });
    expect(meetings[0].endedAt).toEqual(endedAt);
    expect(getBreak()).toEqual(expect.objectContaining({ endAt: endedAt, durationMinutes: 25 }));
  });

  it('refuses an end time after Resume or before the start', async () => {
    const { service } = build();
    await expect(service.saveQuickDetails('me', 'b1', { agenda: 'Quick sync', type: 'INTERNAL', endedAt: '2026-11-25T06:00:00.000Z' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.saveQuickDetails('me', 'b1', { agenda: 'Quick sync', type: 'INTERNAL', endedAt: '2026-11-25T04:59:00.000Z' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('needs an agenda and a type', async () => {
    const { service } = build();
    await expect(service.saveQuickDetails('me', 'b1', { agenda: 'x', type: 'INTERNAL' })).rejects.toThrow('agenda');
    await expect(service.saveQuickDetails('me', 'b1', { agenda: 'Sync', type: 'NOPE' })).rejects.toThrow('type');
  });

  it('cannot be filled in while the meeting is still running, or twice', async () => {
    const running = build({ breakLog: { id: 'b1', userId: 'me', breakType: 'MEETING', source: QUICK_MEETING_SOURCE, meetingId: null, startAt: START, endAt: null } });
    await expect(running.service.saveQuickDetails('me', 'b1', { agenda: 'Sync', type: 'INTERNAL' })).rejects.toBeInstanceOf(ConflictException);

    const done = build({ breakLog: { id: 'b1', userId: 'me', breakType: 'MEETING', source: QUICK_MEETING_RECORDED_SOURCE, meetingId: 'm9', startAt: START, endAt: RESUMED } });
    await expect(done.service.saveQuickDetails('me', 'b1', { agenda: 'Sync', type: 'INTERNAL' })).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('Planned meeting starting later today', () => {
  beforeAll(() => jest.useFakeTimers({ now: new Date('2026-11-25T05:00:00.000Z'), doNotFake: ['nextTick', 'setImmediate'] }));
  afterAll(() => jest.useRealTimers());

  function plannedBuild() {
    const built = build({ people: [user('tl', 'TEAM_LEAD'), user('mgr', 'MANAGER')] });
    // The approval plan reads the senior people and leave.
    built.prisma.user.findMany = jest.fn(async ({ where }) => where?.id?.in
      ? where.id.in.map((id: string) => [user('me', 'EMPLOYEE'), user('p1', 'EMPLOYEE'), user('tl', 'TEAM_LEAD'), user('mgr', 'MANAGER')].find((p) => p.id === id)).filter(Boolean)
      : [user('tl', 'TEAM_LEAD'), user('mgr', 'MANAGER')]);
    built.prisma.leaveRequest = { findMany: jest.fn(async () => []) };
    built.prisma.breakLog.findMany = jest.fn(async () => []);
    // The summary reads the saved meeting back with its people.
    built.prisma.meeting.findUnique = jest.fn(async ({ where }) => {
      const row = built.meetings.find((m: any) => m.id === where.id);
      return row ? { ...row, participants: [], approvalResponses: [] } : null;
    });
    return built;
  }

  it('books the meeting without pausing anyone, and the invite says the time', async () => {
    const { service, meetings, workday, notifications } = plannedBuild();
    await service.start('me', { agenda: 'Sprint planning', type: 'INTERNAL', participantIds: ['p1'], startAt: '2026-11-25T08:30:00.000Z' });

    expect(meetings[0]).toEqual(expect.objectContaining({ kind: 'PLANNED', status: 'PENDING', timingMode: 'SCHEDULED', startedAt: null }));
    expect(meetings[0].scheduledStartAt).toEqual(new Date('2026-11-25T08:30:00.000Z'));
    expect(workday.startBreak).not.toHaveBeenCalled();
    expect(notifications.create).toHaveBeenCalledWith('p1', 'Meeting invite', expect.stringContaining('at 2:00 PM'), expect.anything(), '/dashboard', 'm1', 'Meeting');
  });

  it('starts now when no later time is given', async () => {
    const { service, meetings, workday } = plannedBuild();
    await service.start('me', { agenda: 'Sprint planning', type: 'INTERNAL', participantIds: ['p1'] });
    expect(meetings[0].status).toBe('IN_PROGRESS');
    expect(workday.startBreak).toHaveBeenCalled();
  });

  it('only allows later today', async () => {
    const { service } = plannedBuild();
    await expect(service.start('me', { agenda: 'Tomorrow', type: 'INTERNAL', participantIds: ['p1'], startAt: '2026-11-26T05:00:00.000Z' })).rejects.toThrow('later today');
  });

  it('accepting a later meeting books the place; work pauses only at the start time', async () => {
    const { service, prisma, workday } = plannedBuild();
    prisma.meetingParticipant.findUnique = jest.fn(async () => ({ id: 'mp1', status: 'INVITED', meeting: { status: 'PENDING' } }));
    const result = await service.respond('p1', 'm1', true);
    expect(result).toEqual({ joined: false, recorded: false, scheduled: true });
    expect(workday.startBreak).not.toHaveBeenCalled();
  });

  it('at the start time, pauses work for everyone who accepted', async () => {
    const { service, prisma, workday } = plannedBuild();
    const due = { id: 'm5', topic: 'Sprint planning', organizerId: 'me', participants: [{ id: 'mp-me', userId: 'me' }, { id: 'mp-p1', userId: 'p1' }] };
    prisma.meeting.findMany = jest.fn(async ({ where }) => (where.status === 'PENDING' && where.scheduledStartAt?.lte && where.reminderSentAt === undefined ? [due] : []));

    await service.processPlannedMeetings(new Date('2026-11-25T08:30:00.000Z'));

    expect(prisma.meeting.updateMany).toHaveBeenCalledWith({ where: { id: 'm5', status: 'PENDING' }, data: expect.objectContaining({ status: 'IN_PROGRESS' }) });
    expect(workday.startBreak).toHaveBeenCalledTimes(2);
    expect(prisma.meetingParticipant.update).toHaveBeenCalledTimes(2);
  });

  it('sends one reminder 5 minutes before', async () => {
    const { service, prisma, notifications } = plannedBuild();
    const soon = { id: 'm6', topic: 'Retro', scheduledStartAt: new Date('2026-11-25T08:30:00.000Z'), participants: [{ userId: 'p1', status: 'ACCEPTED' }, { userId: 'p2', status: 'INVITED' }] };
    prisma.meeting.findMany = jest.fn(async ({ where }) => (where.reminderSentAt === null ? [soon] : []));

    await service.processPlannedMeetings(new Date('2026-11-25T08:26:00.000Z'));

    expect(notifications.create).toHaveBeenCalledWith('p1', 'Meeting in 5 minutes', expect.stringContaining('Your work will pause'), expect.anything(), '/dashboard', 'm6', 'Meeting');
    expect(notifications.create).toHaveBeenCalledWith('p2', 'Meeting in 5 minutes', expect.stringContaining('Accept the invite'), expect.anything(), '/dashboard', 'm6', 'Meeting');
  });

  it('cancels the meeting when nobody who accepted is at work at the start time', async () => {
    const { service, prisma, notifications } = plannedBuild();
    prisma.workSession.findFirst = jest.fn(async () => null);
    const due = { id: 'm7', topic: 'Retro', organizerId: 'me', participants: [{ id: 'mp-me', userId: 'me' }] };
    prisma.meeting.findMany = jest.fn(async ({ where }) => (where.reminderSentAt === undefined && where.scheduledStartAt?.lte ? [due] : []));

    await service.processPlannedMeetings(new Date('2026-11-25T08:30:00.000Z'));

    expect(prisma.meeting.update).toHaveBeenCalledWith({ where: { id: 'm7' }, data: expect.objectContaining({ status: 'CANCELLED' }) });
    expect(notifications.create).toHaveBeenCalledWith('me', 'Meeting not started', expect.any(String), expect.anything(), '/dashboard', 'm7', 'Meeting');
  });
});

describe('Meeting tickets', () => {
  const meeting = {
    id: 'm1', kind: 'PLANNED', topic: 'Sprint planning', meetingType: 'INTERNAL', purpose: 'PLANNING', clientName: null, guestNames: null,
    organizerId: 'me', departmentId: 'd1', approverIds: ['tl'], approvalStatus: 'PENDING', ticketId: null,
    startedAt: new Date('2026-11-25T08:30:00.000Z'), endedAt: new Date('2026-11-25T09:15:00.000Z'),
  };

  it('a planned meeting gets one shared ticket with everyone who joined on it', async () => {
    const { prisma, tickets } = build();
    prisma.meeting.findUnique = jest.fn(async () => ({ ticketId: null }));
    await createMeetingTicket(prisma, meeting, ['me', 'p1', 'p2'], ['P1', 'P2']);
    expect(tickets).toHaveLength(1);
    expect(tickets[0].assignees.create).toEqual([{ userId: 'me' }, { userId: 'p1' }, { userId: 'p2' }]);
  });

  it('never creates a second ticket for the same meeting', async () => {
    const { prisma, tickets } = build();
    const id = await createMeetingTicket(prisma, { ...meeting, ticketId: 't-old' }, [], []);
    expect(id).toBe('t-old');
    expect(tickets).toHaveLength(0);
  });

  it('describes the meeting in plain lines for the approver', () => {
    const text = meetingTicketDescription(meeting, ['P1']);
    expect(text).toContain('Planned meeting');
    expect(text).toContain('Agenda: Sprint planning');
    expect(text).toContain('Purpose: Planning');
    expect(text).toContain('(45 min)');
  });

  it('approval closes the ticket as approved; rejection closes it as rejected', async () => {
    const prisma: any = { ticket: { update: jest.fn(async () => ({})) } };
    await syncMeetingTicketApproval(prisma, 't1', 'APPROVED');
    expect(prisma.ticket.update).toHaveBeenLastCalledWith({ where: { id: 't1' }, data: expect.objectContaining({ approvalState: ApprovalState.APPROVED, status: TicketStatus.DONE }) });
    await syncMeetingTicketApproval(prisma, 't1', 'REJECTED');
    expect(prisma.ticket.update).toHaveBeenLastCalledWith({ where: { id: 't1' }, data: expect.objectContaining({ approvalState: ApprovalState.REJECTED, status: TicketStatus.CLOSED }) });
  });
});

describe('Super Admin approves any meeting', () => {
  it('can decide a meeting they are not listed on, and the ticket follows', async () => {
    const { service, prisma } = build();
    prisma.meeting.findUnique = jest.fn(async () => ({ id: 'm1', topic: 'Sync', organizerId: 'me', approverIds: ['tl'], approvalStatus: 'PENDING', status: 'COMPLETED', ticketId: 't1' }));
    prisma.ticket.update = jest.fn(async () => ({}));
    const result = await service.decide('boss', 'm1', true);
    expect(result).toEqual({ approvalStatus: 'APPROVED' });
    expect(prisma.ticket.update).toHaveBeenCalledWith({ where: { id: 't1' }, data: expect.objectContaining({ approvalState: ApprovalState.APPROVED }) });
  });

  it('anyone else not listed is refused', async () => {
    const { service, prisma } = build();
    prisma.meeting.findUnique = jest.fn(async () => ({ id: 'm1', topic: 'Sync', organizerId: 'me', approverIds: ['tl'], approvalStatus: 'PENDING', status: 'COMPLETED', ticketId: 't1' }));
    await expect(service.decide('p1', 'm1', true)).rejects.toThrow('not an approver');
  });
});
