import { MeetingV2Service } from '../../src/modules/platform/workday/meeting-v2.service';

/**
 * Accepted a running meeting before starting work (owner, 2026-11-26): when work
 * starts, the person joins the meeting — their work pauses for it — the same way
 * accepting while working does. A meeting that already ended is left alone.
 */
function build(opts: { waiting?: any[]; session?: any } = {}) {
  const updates: any[] = [];
  const prisma: any = {
    meetingParticipant: {
      findMany: jest.fn(async () => opts.waiting ?? []),
      update: jest.fn(async (args: any) => { updates.push(args); return {}; }),
    },
    workSession: { findFirst: jest.fn(async () => opts.session ?? null) },
    breakLog: { update: jest.fn(async () => ({})) },
  };
  const workday: any = {
    startBreak: jest.fn(async () => ({ breakLog: { id: 'b-1', startAt: new Date() } })),
    endBreak: jest.fn(async () => ({})),
  };
  const service = new MeetingV2Service(prisma, {} as any, {} as any, workday);
  return { service, prisma, workday, updates };
}

describe('joining an accepted meeting when work starts', () => {
  it('pauses work for the running meeting and marks the person as joined', async () => {
    const { service, prisma, workday, updates } = build({
      waiting: [{ id: 'p-1', meetingId: 'm-1' }],
      session: { id: 's-1', status: 'WORKING', breakLogs: [] },
    });
    await expect(service.joinAcceptedMeetings('rajashree')).resolves.toBe(1);
    expect(prisma.meetingParticipant.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'rajashree', status: 'ACCEPTED', joinedAt: null, meeting: { status: 'IN_PROGRESS' } },
    }));
    expect(workday.startBreak).toHaveBeenCalledWith('rajashree', { breakType: 'MEETING' });
    expect(prisma.breakLog.update).toHaveBeenCalledWith({ where: { id: 'b-1' }, data: expect.objectContaining({ meetingId: 'm-1' }) });
    expect(updates[0].where).toEqual({ id: 'p-1' });
    expect(updates[0].data.joinedAt).toBeInstanceOf(Date);
  });

  it('does nothing when no running meeting is waiting (an ended meeting is never re-opened)', async () => {
    const { service, workday } = build({ waiting: [], session: { id: 's-1', status: 'WORKING', breakLogs: [] } });
    await expect(service.joinAcceptedMeetings('shubham')).resolves.toBe(0);
    expect(workday.startBreak).not.toHaveBeenCalled();
  });

  it('does nothing when work has not started', async () => {
    const { service, workday, updates } = build({ waiting: [{ id: 'p-1', meetingId: 'm-1' }], session: null });
    await expect(service.joinAcceptedMeetings('a')).resolves.toBe(0);
    expect(workday.startBreak).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
  });

  it('a work-started event joins the person and never throws', async () => {
    const { service, workday } = build({ waiting: [{ id: 'p-1', meetingId: 'm-1' }], session: { id: 's-1', status: 'WORKING', breakLogs: [] } });
    await expect(service.joinAcceptedOnWorkStart({ userId: 'a' })).resolves.toBeUndefined();
    expect(workday.startBreak).toHaveBeenCalledTimes(1);
    await expect(service.joinAcceptedOnWorkStart({})).resolves.toBeUndefined();
  });
});
