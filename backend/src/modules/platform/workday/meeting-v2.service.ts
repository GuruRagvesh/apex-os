import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { OnEvent } from '@nestjs/event-emitter';
import { NotificationType } from '@prisma/client';
import { formatInTimeZone } from 'date-fns-tz';
import { PrismaService } from '../../../prisma/prisma.service';
import { COMPANY_CRON_TIMEZONE } from '../../../common/constants/company-time.constants';
import { HierarchyApprovalService, ROLE_RANK } from '../../../common/services/hierarchy-approval.service';
import { NotificationsService } from '../../operations/notifications/notifications.service';
import { WorkdayService } from './workday.service';
import { closeCancelledMeetingTicket, createMeetingTicket, createPlannedMeetingTicket, meetingApprovalLink, syncMeetingTicketApproval, type MeetingForTicket } from './meeting-tickets';

/**
 * Meeting v2.
 *
 * A meeting is planned in one form before it starts: agenda, type, purpose,
 * collaborators and (for External/Custom) outside people. Starting it pauses
 * the organizer's work. Every collaborator gets an invite and only counts as
 * attending once they accept. Each attendee leaves on their own ("Resume
 * work"); the meeting completes when the last joined attendee leaves, and is
 * then approved through the reporting hierarchy.
 */

export const MEETING_TYPES = ['ONE_ON_ONE', 'INTERNAL', 'EXTERNAL', 'CUSTOM'] as const;
export const MEETING_PURPOSES = ['REVIEW', 'PLANNING', 'TRAINING', 'CLIENT', 'STATUS_UPDATE', 'OTHER'] as const;
type MeetingType = typeof MEETING_TYPES[number];

const LEAD_ROLES = new Set(['TEAM_LEAD', 'MANAGER', 'ADMIN', 'SUPER_ADMIN']);
const ADMIN_ROLES = new Set(['ADMIN', 'SUPER_ADMIN']);
export const MEETING_V2_SOURCE = 'MEETING_V2';
export const MEETING_CANCELLED_SOURCE = 'MEETING_CANCELLED';
/** A quick meeting break that is waiting for its details. */
export const QUICK_MEETING_SOURCE = 'QUICK_MEETING';
/** A quick meeting break whose details were filled in. */
export const QUICK_MEETING_RECORDED_SOURCE = 'QUICK_MEETING_RECORDED';
/** Planned meetings may start later the same day, at most this far ahead. */
const MAX_PLANNED_AHEAD_MS = 12 * 60 * 60 * 1000;
const REMINDER_BEFORE_MS = 5 * 60 * 1000;
/**
 * A planned meeting waiting for its start time. Stored as PENDING (an allowed,
 * otherwise unused meeting status) with timingMode SCHEDULED.
 */
export const PLANNED_LATER_STATUS = 'PENDING';

export interface QuickMeetingDetailsInput {
  agenda: string;
  type: string;
  purpose?: string;
  participantIds?: string[];
  guestNames?: string;
  /** When the meeting really ended, if earlier than "Resume". */
  endedAt?: string;
  /** Approvers picked in the form (pre-filled from the rule, can be changed). */
  approverIds?: string[];
  /** Notes (minutes) of the meeting. */
  notes?: string;
}

export interface StartMeetingInput {
  /** Planned meetings only: start later today instead of now (ISO time). */
  startAt?: string;
  agenda: string;
  type: string;
  purpose?: string;
  participantIds?: string[];
  clientName?: string;
  guestNames?: string;
  isDepartmental?: boolean;
  approverId?: string;
  approverIds?: string[];
  notes?: string;
}

type MeetingApprovalCandidate = {
  id: string;
  name: string;
  role: string;
  departmentIds: string[];
  onLeave: boolean;
};

const MAX_NOTES = 5000;

@Injectable()
export class MeetingV2Service {
  private readonly logger = new Logger('MeetingV2Service');

  constructor(
    private readonly prisma: PrismaService,
    private readonly hierarchy: HierarchyApprovalService,
    private readonly notifications: NotificationsService,
    private readonly workday: WorkdayService,
  ) {}

  private roleOf(user: any): string {
    return String(user?.role?.name ?? '').toUpperCase();
  }

  private async actor(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { role: true, department: true, departmentMemberships: { select: { departmentId: true } } } });
    if (!user || !user.isActive) throw new ForbiddenException('Your account is not active.');
    return user;
  }

  /**
   * Every department a person belongs to: the main one plus any second department
   * (owner, 2026-11-26 — people in a department as a 2nd department count as in it).
   */
  private departmentIdsOf(user: any): string[] {
    return [...new Set([user.departmentId, ...((user.departmentMemberships ?? []).map((m: any) => m.departmentId))].filter(Boolean))] as string[];
  }

  private personShape(user: any) {
    return {
      id: user.id,
      name: user.name,
      role: this.roleOf(user),
      departmentId: user.departmentId ?? null,
      departmentName: user.department?.name ?? null,
      departmentIds: this.departmentIdsOf(user),
    };
  }

  /** People currently inside a running meeting (their work is paused for it). */
  private async busyUserIds(userIds: string[]): Promise<Set<string>> {
    if (!userIds.length) return new Set();
    const open = await this.prisma.breakLog.findMany({
      where: { userId: { in: userIds }, breakType: 'MEETING', endAt: null },
      select: { userId: true },
    });
    return new Set(open.map((row) => row.userId));
  }

  /** Everything the start form needs, from real records only. */
  async options(userId: string) {
    const me = await this.actor(userId);
    const role = this.roleOf(me);
    const [people, departments, chain, defaultApprovers] = await Promise.all([
      this.prisma.user.findMany({
        where: { isActive: true, id: { not: userId } },
        include: { role: true, department: true, departmentMemberships: { select: { departmentId: true } } },
        orderBy: { name: 'asc' },
      }),
      this.prisma.department.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      this.hierarchy.resolveApproverChainFor(userId),
      this.hierarchy.resolveMeetingApprovers(userId, []),
    ]);
    const [busy, approvalCandidates, myRank] = await Promise.all([
      this.busyUserIds(people.map((p) => p.id)),
      this.approvalCandidates(),
      this.hierarchy.effectiveRank(me),
    ]);
    return {
      me: this.personShape(me),
      canCreateInternal: LEAD_ROLES.has(role),
      departments,
      people: people.map((p) => ({ ...this.personShape(p), inMeeting: busy.has(p.id) })),
      approverChain: chain,
      approvalCandidates,
      // Who a meeting with nobody else in it goes to (see resolveMeetingApprovers).
      meetingApproverIds: defaultApprovers.map((entry) => entry.id),
      // People who may be picked by hand as approvers: only someone above this person.
      approverChoiceIds: approvalCandidates.filter((c) => this.canPick(myRank, c.role) && c.id !== userId).map((c) => c.id),
      myTeamLeadId: chain.find((c) => c.tier === 'TEAM_LEAD')?.id ?? null,
      myManagerId: chain.find((c) => c.tier === 'MANAGER')?.id ?? null,
    };
  }

  /** A planned meeting's later start: today (company time), in the future, at most 12 hours ahead. */
  private plannedStart(value: string | undefined, now: Date): Date | null {
    if (!value) return null;
    const startAt = new Date(value);
    if (Number.isNaN(startAt.getTime())) throw new BadRequestException('Choose a valid start time.');
    // A minute or less ahead simply starts now.
    if (startAt.getTime() <= now.getTime() + 60_000) return null;
    const day = (date: Date) => formatInTimeZone(date, COMPANY_CRON_TIMEZONE, 'yyyy-MM-dd');
    if (day(startAt) !== day(now) || startAt.getTime() - now.getTime() > MAX_PLANNED_AHEAD_MS) {
      throw new BadRequestException('A planned meeting can start later today only.');
    }
    return startAt;
  }

  private cleanList(value?: string): string | null {
    const text = String(value ?? '').split(',').map((part) => part.trim()).filter(Boolean).join(', ');
    return text ? text.slice(0, 500) : null;
  }

  /** Active senior people who can validate a meeting, including manager department access. */
  private async approvalCandidates(): Promise<MeetingApprovalCandidate[]> {
    const now = new Date();
    const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(now); dayEnd.setHours(23, 59, 59, 999);
    const [seniors, leaveRows] = await Promise.all([
      this.prisma.user.findMany({
        where: { isActive: true, role: { name: { in: ['TEAM_LEAD', 'MANAGER', 'ADMIN', 'SUPER_ADMIN'] } } },
        include: { role: true, department: true, managedDepts: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.leaveRequest.findMany({
        where: { status: 'APPROVED', startDate: { lte: dayEnd }, endDate: { gte: dayStart } },
        select: { userId: true },
      }),
    ]);
    const away = new Set(leaveRows.map((row) => row.userId));
    return seniors.map((person: any) => ({
      id: person.id,
      name: person.name,
      role: this.roleOf(person),
      departmentIds: [...new Set([
        person.departmentId,
        ...(person.managedDepts ?? []).map((access: any) => access.departmentId),
      ].filter(Boolean))] as string[],
      onLeave: away.has(person.id),
    }));
  }

  /** Someone of role `candidateRole` may approve a meeting of someone of this rank (see effectiveRank). */
  private canPick(organizerRank: number, candidateRole: string): boolean {
    const o = organizerRank;
    const c = ROLE_RANK[candidateRole] ?? 0;
    return c >= ROLE_RANK.TEAM_LEAD && (c > o || (c >= ROLE_RANK.ADMIN && c >= o));
  }

  /** Who the meeting would go to, for the people picked so far (the form pre-fills this). */
  async suggestApprovers(userId: string, participantIds: string[]) {
    await this.actor(userId);
    const ids = [...new Set(participantIds.map(String))].filter((id) => id && id !== userId).slice(0, 100);
    const approvers = await this.hierarchy.resolveMeetingApprovers(userId, ids);
    return { approverIds: approvers.map((a) => a.id), approvers };
  }

  /**
   * Approvers (owner, 9 Dec 2026): the ones picked in the form, each of whom must be above
   * the organizer; otherwise the rule (see HierarchyApprovalService.resolveMeetingApprovers).
   * Everyone listed is asked and the first decision counts. Never the organizer.
   */
  private async pickApprovers(organizer: any, participantIds: string[], requested?: string[]): Promise<string[]> {
    const ids = [...new Set((requested ?? []).map(String).filter(Boolean))];
    if (ids.length) {
      for (const id of ids) {
        if (!(await this.hierarchy.canApproveMeetingOf(organizer.id, id))) {
          throw new BadRequestException('Choose approvers above you: a Team Lead, Manager or Admin.');
        }
      }
      return ids;
    }
    return (await this.hierarchy.resolveMeetingApprovers(organizer.id, participantIds)).map((c) => c.id);
  }

  private cleanNotes(...parts: (string | null | undefined)[]): string | null {
    const text = parts.map((part) => String(part ?? '').trim()).filter(Boolean).join('\n\n');
    return text ? text.slice(0, MAX_NOTES) : null;
  }

  async start(userId: string, input: StartMeetingInput) {
    const organizer = await this.actor(userId);
    const role = this.roleOf(organizer);
    const agenda = String(input.agenda ?? '').trim();
    if (agenda.length < 3 || agenda.length > 200) throw new BadRequestException('The agenda must be 3 to 200 characters.');
    const type = String(input.type ?? '').toUpperCase() as MeetingType;
    if (!MEETING_TYPES.includes(type)) throw new BadRequestException('Choose a meeting type.');
    const purpose = input.purpose ? String(input.purpose).toUpperCase() : null;
    if (purpose && !(MEETING_PURPOSES as readonly string[]).includes(purpose)) throw new BadRequestException('Choose a valid purpose.');
    const isDepartmental = type === 'INTERNAL' && (Boolean(input.isDepartmental) || !LEAD_ROLES.has(role));
    if (type === 'INTERNAL' && !LEAD_ROLES.has(role) && !isDepartmental) {
      throw new ForbiddenException('Employees can start a departmental meeting only.');
    }

    const ids = [...new Set((input.participantIds ?? []).map(String))].filter((id) => id && id !== userId);
    const people = ids.length
      ? await this.prisma.user.findMany({ where: { id: { in: ids }, isActive: true }, include: { role: true, department: true, departmentMemberships: { select: { departmentId: true } } } })
      : [];
    if (people.length !== ids.length) throw new BadRequestException('One or more selected people are not available.');
    const clientName = type === 'EXTERNAL' ? this.cleanList(input.clientName) : null;
    const guestNames = type === 'CUSTOM' || type === 'EXTERNAL' ? this.cleanList(input.guestNames) : null;

    // Same department = they share a main or second department (owner, 2026-11-26).
    const organizerDepts = new Set(this.departmentIdsOf(organizer));
    const sameDept = (p: any) => this.departmentIdsOf(p).some((id) => organizerDepts.has(id));
    // Admin and Super Admin run the whole company: an Internal meeting may include anyone.
    const organizerIsAdmin = ADMIN_ROLES.has(role);
    // A one-on-one can be with anyone in the company: any department, any role, up to the CEO
    // (owner, 10 Dec 2026). The approver rule still applies (a senior person in it is asked).
    if (type === 'ONE_ON_ONE' && people.length !== 1) throw new BadRequestException('A one-on-one meeting has exactly one other person.');
    if (type === 'INTERNAL') {
      if (!people.length) throw new BadRequestException('Add at least one person from your department.');
      const outside = organizerIsAdmin ? [] : people.filter((p) => !sameDept(p) && !(ADMIN_ROLES.has(this.roleOf(p)) && LEAD_ROLES.has(role)));
      if (outside.length) throw new BadRequestException(`${outside.map((p) => p.name).join(', ')} ${outside.length === 1 ? 'is' : 'are'} not in your department.`);
    }
    if (type === 'EXTERNAL' && !people.length && !clientName) throw new BadRequestException('Add people from another department, or a client.');
    if (type === 'CUSTOM' && !people.length && !guestNames) throw new BadRequestException('Add at least one person.');

    const busy = await this.busyUserIds(ids);
    if (busy.size) {
      const names = people.filter((p) => busy.has(p.id)).map((p) => p.name);
      throw new ConflictException(`${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} already in a meeting.`);
    }

    const approverIds = await this.pickApprovers(organizer, ids, input.approverIds ?? (input.approverId ? [input.approverId] : undefined));
    const approverPeople = approverIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: approverIds } }, select: { id: true, name: true } })
      : [];
    const now = new Date();
    const counterparty = people[0] ?? organizer;
    const startAt = this.plannedStart(input.startAt, now);
    const later = Boolean(startAt);

    const meeting = await this.prisma.meeting.create({
      data: {
        topic: agenda,
        kind: 'PLANNED',
        meetingType: type,
        timingMode: later ? 'SCHEDULED' : 'IMMEDIATE',
        scheduledStartAt: startAt,
        departmentId: organizer.departmentId,
        organizerId: userId,
        organizerNameSnapshot: organizer.name,
        counterpartyId: counterparty.id,
        counterpartyNameSnapshot: counterparty.name,
        visibility: people.length ? 'SHARED' : 'PERSONAL',
        createdByRole: role,
        status: later ? PLANNED_LATER_STATUS : 'IN_PROGRESS',
        requestedAt: now,
        startedAt: later ? null : now,
        purpose,
        clientName,
        guestNames,
        isDepartmental,
        approverIds,
        approvalStatus: approverIds.length ? 'PENDING' : 'NOT_REQUIRED',
        notes: this.cleanNotes(input.notes),
        participants: {
          create: [
            { userId, displayNameSnapshot: organizer.name, status: 'ACCEPTED', respondedAt: now, joinedAt: later ? null : now },
            ...people.map((p) => ({ userId: p.id, displayNameSnapshot: p.name, status: 'INVITED' })),
          ],
        },
        approvalResponses: approverPeople.length ? {
          create: approverPeople.map((approver) => ({
            approverId: approver.id,
            approverNameSnapshot: approver.name,
            status: 'PENDING',
          })),
        } : undefined,
      },
    });

    // Starting later: nobody's work pauses until the start time (see startDuePlannedMeetings).
    if (!later) {
      try {
        const { breakLog } = await this.workday.startBreak(userId, { breakType: 'MEETING' });
        await this.prisma.breakLog.update({ where: { id: breakLog.id }, data: { meetingId: meeting.id, source: MEETING_V2_SOURCE } });
      } catch (error) {
        await this.prisma.meeting.delete({ where: { id: meeting.id } });
        throw error;
      }
    }

    // The meeting's ticket exists from booking and shows as Open (owner, 9 Dec 2026).
    await createMeetingTicket(this.prisma, meeting as unknown as MeetingForTicket, [], people.map((p) => p.name), { booked: true });

    const at = startAt ? formatInTimeZone(startAt, COMPANY_CRON_TIMEZONE, 'h:mm a') : null;
    await Promise.all(people.map((p) => this.notifications.create(
      p.id,
      'Meeting invite',
      at
        ? `${organizer.name} invited you to "${agenda}" at ${at}. Accept and your work pauses for it when it starts.`
        : `${organizer.name} added you to "${agenda}". Accept and your work pauses for the meeting.`,
      NotificationType.INFO,
      '/dashboard',
      meeting.id,
      'Meeting',
    ).catch(() => undefined)));
    await Promise.all(approverIds.map((id) => this.notifications.create(
      id,
      at ? 'Meeting planned — validation will be needed' : 'Meeting started — validation will be needed',
      at
        ? `${organizer.name} planned "${agenda}" for ${at}. You will be asked to validate its recorded time after the meeting ends.`
        : `${organizer.name} started "${agenda}". You will be asked to validate its recorded time after the meeting ends.`,
      NotificationType.INFO,
      '/dashboard',
      meeting.id,
      'Meeting',
    ).catch(() => undefined)));

    return this.summary(meeting.id, userId);
  }

  /** A meeting as the screens need it, from the viewer's point of view. */
  async summary(meetingId: string, viewerId: string) {
    const meeting = await this.prisma.meeting.findUnique({
      where: { id: meetingId },
      include: {
        participants: { include: { user: { select: { id: true, name: true, role: { select: { name: true } } } } } },
        approvalResponses: { select: { approverId: true, approverNameSnapshot: true, status: true, decidedAt: true } },
      },
    });
    if (!meeting) throw new NotFoundException('Meeting not found.');
    const approverNames = meeting.approverIds.length
      ? (await this.prisma.user.findMany({ where: { id: { in: meeting.approverIds } }, select: { name: true } })).map((u) => u.name)
      : [];
    return {
      id: meeting.id,
      kind: meeting.kind,
      agenda: meeting.topic,
      type: meeting.meetingType,
      scheduledStartAt: meeting.scheduledStartAt,
      ticketId: meeting.ticketId,
      notes: meeting.notes ?? null,
      purpose: meeting.purpose,
      isDepartmental: meeting.isDepartmental,
      clientName: meeting.clientName,
      guestNames: meeting.guestNames,
      status: meeting.status,
      approvalStatus: meeting.approvalStatus,
      approverNames,
      approvalResponses: meeting.approvalResponses,
      startedAt: meeting.startedAt,
      endedAt: meeting.endedAt,
      organizer: { id: meeting.organizerId, name: meeting.organizerNameSnapshot },
      isOrganizer: meeting.organizerId === viewerId,
      // Listed as an approver (Super Admins also see every pending meeting, but only listed approvers get the pop-up).
      isApprover: meeting.approverIds.includes(viewerId),
      attendees: meeting.participants.map((p) => ({
        userId: p.userId,
        name: p.displayNameSnapshot,
        role: (p.user as any)?.role?.name ?? null,
        status: p.status,
        joinedAt: p.joinedAt,
        leftAt: p.leftAt,
      })),
    };
  }

  /** The viewer's running meeting, if their work is paused for one. */
  async active(userId: string) {
    const open = await this.prisma.breakLog.findFirst({
      where: { userId, breakType: 'MEETING', endAt: null, meetingId: { not: null } },
      select: { meetingId: true },
      orderBy: { startAt: 'desc' },
    });
    return open?.meetingId ? this.summary(open.meetingId, userId) : null;
  }

  /**
   * Meetings this person planned for later that have not started yet (owner,
   * 2026-11-26): the Meeting chooser lists them so the organizer can cancel one.
   */
  async plannedLater(userId: string) {
    const rows = await this.prisma.meeting.findMany({
      where: { organizerId: userId, status: PLANNED_LATER_STATUS, timingMode: 'SCHEDULED', scheduledStartAt: { gt: new Date() } },
      select: { id: true },
      orderBy: { scheduledStartAt: 'asc' },
    });
    return Promise.all(rows.map((row) => this.summary(row.id, userId)));
  }

  async invites(userId: string) {
    const rows = await this.prisma.meetingParticipant.findMany({
      // Planned-for-later meetings are answered ahead of time.
      where: { userId, status: 'INVITED', meeting: { status: { in: ['IN_PROGRESS', PLANNED_LATER_STATUS] } } },
      select: { meetingId: true },
      orderBy: { createdAt: 'asc' },
    });
    return Promise.all(rows.map((row) => this.summary(row.meetingId, userId)));
  }

  async respond(userId: string, meetingId: string, accept: boolean) {
    const participant = await this.prisma.meetingParticipant.findUnique({
      where: { meetingId_userId: { meetingId, userId } },
      include: { meeting: true },
    });
    if (!participant) throw new NotFoundException('You are not invited to this meeting.');
    if (participant.status !== 'INVITED') throw new ConflictException('You have already answered this invite.');
    const scheduled = participant.meeting.status === PLANNED_LATER_STATUS;
    if (participant.meeting.status !== 'IN_PROGRESS' && !scheduled) throw new ConflictException('This meeting has already ended.');
    const now = new Date();

    if (!accept) {
      await this.prisma.meetingParticipant.update({ where: { id: participant.id }, data: { status: 'REJECTED', respondedAt: now } });
      return { joined: false, recorded: false };
    }

    // A meeting planned for later: accepting books the place; work pauses when it starts.
    if (scheduled) {
      await this.prisma.meetingParticipant.update({ where: { id: participant.id }, data: { status: 'ACCEPTED', respondedAt: now } });
      return { joined: false, recorded: false, scheduled: true };
    }

    const recorded = await this.joinNow(userId, meetingId);
    if (!recorded) {
      await this.prisma.meetingParticipant.update({ where: { id: participant.id }, data: { status: 'ACCEPTED', respondedAt: now } });
      return { joined: true, recorded: false };
    }
    await this.prisma.meetingParticipant.update({ where: { id: participant.id }, data: { status: 'ACCEPTED', respondedAt: now, joinedAt: now } });
    return { joined: true, recorded: true };
  }

  /**
   * Pauses this person's work for the meeting, the same way the organiser's
   * was. Someone on a normal break ends it first. Returns false when they have
   * not started work (they count as attending, but no time is recorded).
   */
  private async joinNow(userId: string, meetingId: string): Promise<boolean> {
    const session = await this.prisma.workSession.findFirst({
      where: { userId, logoutAt: null, status: { in: ['WORKING', 'ON_BREAK', 'IDLE'] } },
      orderBy: { createdAt: 'desc' },
      include: { breakLogs: { where: { endAt: null } } },
    });
    if (session?.breakLogs.some((b) => b.breakType === 'MEETING')) throw new ConflictException('You are already in a meeting.');
    if (!session) return false;
    if (session.status === 'ON_BREAK') await this.workday.endBreak(userId, 'MEETING_JOIN');
    const { breakLog } = await this.workday.startBreak(userId, { breakType: 'MEETING' });
    await this.prisma.breakLog.update({ where: { id: breakLog.id }, data: { meetingId, source: MEETING_V2_SOURCE } });
    return true;
  }

  /**
   * Someone accepted a running meeting before starting work (owner, 2026-11-26 — the
   * meeting did not start for them). When their work starts, they join it now, the
   * same way accepting while working does. A meeting that already ended is left alone.
   */
  @OnEvent('workday.started', { async: true })
  async joinAcceptedOnWorkStart(payload: { userId?: string }) {
    if (!payload?.userId) return;
    try {
      await this.joinAcceptedMeetings(payload.userId);
    } catch (error: any) {
      this.logger?.warn?.(`Could not join accepted meeting on work start: ${error?.message ?? error}`);
    }
  }

  /** Joins every running meeting this person accepted but has not joined yet. Returns how many. */
  async joinAcceptedMeetings(userId: string): Promise<number> {
    const waiting = await this.prisma.meetingParticipant.findMany({
      where: { userId, status: 'ACCEPTED', joinedAt: null, meeting: { status: 'IN_PROGRESS' } },
      select: { id: true, meetingId: true },
      orderBy: { respondedAt: 'asc' },
    });
    let joined = 0;
    for (const row of waiting) {
      // One meeting at a time: once paused for one, the rest wait (as today, "already in a meeting").
      let recorded = false;
      try { recorded = await this.joinNow(userId, row.meetingId); } catch { break; }
      if (!recorded) break;
      await this.prisma.meetingParticipant.update({ where: { id: row.id }, data: { joinedAt: new Date() } });
      joined += 1;
      break;
    }
    return joined;
  }

  /** "Resume work": ends the meeting for the viewer only. */
  async leave(userId: string, meetingId: string) {
    const open = await this.prisma.breakLog.findFirst({ where: { userId, meetingId, breakType: 'MEETING', endAt: null } });
    if (!open) throw new ConflictException('You are not in this meeting.');
    const result = await this.workday.endBreak(userId, 'MEETING_LEAVE');
    await this.prisma.meetingParticipant.updateMany({ where: { meetingId, userId }, data: { status: 'LEFT', leftAt: new Date() } });
    await this.completeIfEmpty(meetingId);
    return result;
  }

  /** The last joined attendee leaving completes the meeting and asks for approval. */
  private async completeIfEmpty(meetingId: string) {
    const stillIn = await this.prisma.breakLog.count({ where: { meetingId, breakType: 'MEETING', endAt: null } });
    if (stillIn > 0) return;
    const now = new Date();
    const meeting = await this.prisma.meeting.update({
      where: { id: meetingId },
      data: { status: 'COMPLETED', endedAt: now },
    });
    await this.prisma.meetingParticipant.updateMany({ where: { meetingId, status: 'INVITED' }, data: { status: 'REJECTED', respondedAt: now } });
    // One shared ticket for the meeting, with everyone who joined on it.
    await createPlannedMeetingTicket(this.prisma, meetingId);
    if (meeting.approvalStatus === 'PENDING') {
      await Promise.all(meeting.approverIds.map((id) => this.notifications.create(
        id,
        'Meeting waiting for your approval',
        `${meeting.organizerNameSnapshot}'s meeting "${meeting.topic}" has ended. Approve or reject it in Apex.`,
        NotificationType.INFO,
        meetingApprovalLink(meeting.id),
        meeting.id,
        'Meeting',
      ).catch(() => undefined)));
    }
  }

  /** The organizer says the meeting never happened: nothing is recorded for anyone. */
  async cancel(userId: string, meetingId: string) {
    const meeting = await this.prisma.meeting.findUnique({ where: { id: meetingId } });
    if (!meeting) throw new NotFoundException('Meeting not found.');
    if (meeting.organizerId !== userId) throw new ForbiddenException('Only the person who started the meeting can cancel it.');
    if (meeting.status === PLANNED_LATER_STATUS) {
      // Not started yet: nobody's time was recorded. Tell everyone who was invited.
      const now = new Date();
      const invited = await this.prisma.meetingParticipant.findMany({
        where: { meetingId, userId: { not: userId }, status: { in: ['INVITED', 'ACCEPTED'] } },
        select: { userId: true },
      });
      await this.prisma.$transaction([
        this.prisma.meetingParticipant.updateMany({ where: { meetingId, status: 'INVITED' }, data: { status: 'REJECTED', respondedAt: now } }),
        this.prisma.meeting.update({ where: { id: meetingId }, data: { status: 'CANCELLED', endedAt: now, approvalStatus: 'NOT_REQUIRED' } }),
      ]);
      await closeCancelledMeetingTicket(this.prisma, meeting.ticketId);
      await Promise.all(invited.filter((p) => p.userId).map((p) => this.notifications.create(
        p.userId!, 'Meeting cancelled', `${meeting.organizerNameSnapshot} cancelled "${meeting.topic}".`,
        NotificationType.INFO, '/dashboard', meeting.id, 'Meeting',
      ).catch(() => undefined)));
      return { cancelled: true };
    }
    if (meeting.status !== 'IN_PROGRESS') throw new ConflictException('This meeting has already ended.');
    const open = await this.prisma.breakLog.findMany({ where: { meetingId, breakType: 'MEETING', endAt: null }, select: { userId: true } });
    for (const row of open) await this.workday.endBreak(row.userId, 'MEETING_CANCEL');
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.breakLog.updateMany({ where: { meetingId }, data: { source: MEETING_CANCELLED_SOURCE } }),
      this.prisma.meetingParticipant.updateMany({ where: { meetingId, status: 'INVITED' }, data: { status: 'REJECTED', respondedAt: now } }),
      this.prisma.meeting.update({ where: { id: meetingId }, data: { status: 'CANCELLED', endedAt: now, approvalStatus: 'NOT_REQUIRED' } }),
    ]);
    await closeCancelledMeetingTicket(this.prisma, meeting.ticketId);
    return { cancelled: true };
  }

  async approvals(userId: string) {
    const viewer = await this.actor(userId);
    // Super Admin can approve every meeting, so every pending one is listed.
    const superAdmin = this.roleOf(viewer) === 'SUPER_ADMIN';
    const rows = await this.prisma.meeting.findMany({
      where: {
        approvalStatus: 'PENDING',
        status: 'COMPLETED',
        OR: superAdmin ? undefined : [
          { approvalResponses: { some: { approverId: userId, status: 'PENDING' } } },
          // Compatibility for meetings created before the response ledger.
          { approvalResponses: { none: {} }, approverIds: { has: userId } },
        ],
      },
      select: { id: true },
      orderBy: { endedAt: 'asc' },
      take: 50,
    });
    return Promise.all(rows.map((row) => this.summary(row.id, userId)));
  }

  async decide(userId: string, meetingId: string, approve: boolean) {
    const meeting = await this.prisma.meeting.findUnique({ where: { id: meetingId } });
    if (!meeting) throw new NotFoundException('Meeting not found.');
    if (meeting.organizerId === userId) throw new ForbiddenException('You cannot approve your own meeting.');
    const isApprover = meeting.approverIds.includes(userId);
    const superAdmin = !isApprover && this.roleOf(await this.actor(userId)) === 'SUPER_ADMIN';
    if (!isApprover && !superAdmin) throw new ForbiddenException('You are not an approver for this meeting.');
    if (meeting.approvalStatus !== 'PENDING' || meeting.status !== 'COMPLETED') throw new ConflictException('This meeting has already been decided.');
    const response = isApprover
      ? await this.prisma.meetingApprovalResponse.findUnique({ where: { meetingId_approverId: { meetingId, approverId: userId } } })
      : null;
    let finalStatus: 'APPROVED' | 'REJECTED';
    if (!response) {
      // A Super Admin's decision is final; so is one on a meeting from before the per-approver ledger.
      // Compatibility for meetings created before the per-approver ledger.
      const decided = await this.prisma.meeting.updateMany({
        where: { id: meetingId, approvalStatus: 'PENDING' },
        data: { approvalStatus: approve ? 'APPROVED' : 'REJECTED', decidedById: userId, decidedAt: new Date() },
      });
      if (decided.count === 0) throw new ConflictException('This meeting has already been decided.');
      finalStatus = approve ? 'APPROVED' : 'REJECTED';
    } else {
      if (response.status !== 'PENDING') throw new ConflictException('You have already decided this meeting.');
      finalStatus = await this.prisma.$transaction(async (tx) => {
        const changed = await tx.meetingApprovalResponse.updateMany({
          where: { id: response.id, status: 'PENDING' },
          data: { status: approve ? 'APPROVED' : 'REJECTED', decidedAt: new Date() },
        });
        if (changed.count === 0) throw new ConflictException('You have already decided this meeting.');
        // The first decision counts (owner, 9 Dec 2026): one approval is enough.
        const decided = await tx.meeting.updateMany({
          where: { id: meetingId, approvalStatus: 'PENDING' },
          data: { approvalStatus: approve ? 'APPROVED' : 'REJECTED', decidedById: userId, decidedAt: new Date() },
        });
        if (decided.count === 0) throw new ConflictException('This meeting has already been decided.');
        return approve ? 'APPROVED' as const : 'REJECTED' as const;
      });
    }
    await syncMeetingTicketApproval(this.prisma, meeting.ticketId, finalStatus);
    const deciderName = (await this.prisma.user.findUnique({ where: { id: userId }, select: { name: true } }).catch(() => null))?.name ?? 'an approver';
    // The other approvers' "waiting for your approval" notices are done with: one decision closes the meeting.
    await this.prisma.notification.updateMany({
      where: { entityType: 'Meeting', entityId: meeting.id, isRead: false, userId: { not: userId }, title: { contains: 'approval' } },
      data: { isRead: true },
    }).catch(() => undefined);
    await this.notifications.create(
      meeting.organizerId,
      finalStatus === 'APPROVED' ? 'Meeting approved' : 'Meeting rejected',
      `"${meeting.topic}" was ${finalStatus.toLowerCase()} by ${deciderName}.`,
      finalStatus === 'REJECTED' ? NotificationType.WARNING : NotificationType.SUCCESS,
      '/dashboard',
      meeting.id,
      'Meeting',
    ).catch(() => undefined);
    return { approvalStatus: finalStatus };
  }

  /**
   * Meeting notes for Quick access (owner, 9 Dec 2026): the shared notes of every
   * meeting this person ran or joined, plus notes typed in a quick meeting that is
   * not filled in yet. Read from the meeting itself, so they always match the
   * meeting and its ticket. Newest first.
   */
  async myNotes(userId: string) {
    const [meetings, quick] = await Promise.all([
      this.prisma.meeting.findMany({
        where: {
          notes: { not: null },
          NOT: { notes: '' },
          OR: [
            { organizerId: userId },
            { participants: { some: { userId, status: { in: ['ACCEPTED', 'LEFT'] } } } },
            { kind: 'QUICK', participants: { some: { userId } } },
          ],
        },
        orderBy: [{ startedAt: 'desc' }, { createdAt: 'desc' }],
        take: 50,
        select: { id: true, topic: true, kind: true, status: true, notes: true, startedAt: true, endedAt: true, createdAt: true, ticketId: true, organizerNameSnapshot: true },
      }),
      this.prisma.breakLog.findMany({
        where: { userId, breakType: 'MEETING', meetingId: null, source: QUICK_MEETING_SOURCE, note: { not: null }, NOT: { note: '' } },
        orderBy: { startAt: 'desc' },
        take: 10,
        select: { id: true, note: true, startAt: true, endAt: true },
      }),
    ]);
    return [
      ...quick.map((b) => ({ id: `break:${b.id}`, meetingId: null, agenda: 'Quick meeting (details not filled in yet)', kind: 'QUICK', notes: b.note!, startedAt: b.startAt, endedAt: b.endAt, ticketId: null, organizerName: null })),
      ...meetings.map((m) => ({ id: m.id, meetingId: m.id, agenda: m.topic, kind: m.kind, notes: m.notes!, startedAt: m.startedAt ?? m.createdAt, endedAt: m.endedAt, ticketId: m.ticketId, organizerName: m.organizerNameSnapshot })),
    ];
  }

  /** The meeting's shared notes: anyone in the meeting (or who organized it) can write them. */
  async saveNotes(userId: string, meetingId: string, notes: string) {
    const meeting = await this.prisma.meeting.findUnique({ where: { id: meetingId }, select: { id: true, organizerId: true, status: true } });
    if (!meeting) throw new NotFoundException('Meeting not found.');
    const inIt = meeting.organizerId === userId
      || (await this.prisma.meetingParticipant.count({ where: { meetingId, userId, status: { in: ['ACCEPTED', 'LEFT'] } } })) > 0;
    if (!inIt) throw new ForbiddenException('Only people in this meeting can write its notes.');
    if (meeting.status === 'CANCELLED') throw new ConflictException('This meeting was cancelled.');
    const text = String(notes ?? '').slice(0, MAX_NOTES);
    await this.prisma.meeting.update({ where: { id: meetingId }, data: { notes: text.trim() ? text : null } });
    return { notes: text.trim() ? text : null };
  }

  /** Notes typed during a quick meeting, kept on its break until the details are filled. */
  async saveQuickNotes(userId: string, breakLogId: string, notes: string) {
    const text = String(notes ?? '').slice(0, MAX_NOTES);
    const saved = await this.prisma.breakLog.updateMany({
      where: { id: breakLogId, userId, breakType: 'MEETING', source: QUICK_MEETING_SOURCE, meetingId: null },
      data: { note: text.trim() ? text : null },
    });
    if (saved.count === 0) throw new NotFoundException('This quick meeting was not found.');
    return { notes: text.trim() ? text : null };
  }

  // ── Quick meeting: pause now, add the details when back ───────────────────

  /** Two clicks: Meeting → Quick meeting. Work pauses at once; nothing to fill in yet. */
  async startQuick(userId: string) {
    await this.actor(userId);
    const { breakLog } = await this.workday.startBreak(userId, { breakType: 'MEETING' });
    await this.prisma.breakLog.update({ where: { id: breakLog.id }, data: { source: QUICK_MEETING_SOURCE } });
    return { breakLogId: breakLog.id, startedAt: breakLog.startAt };
  }

  /** Quick meetings this person has come back from but not described yet. */
  async pendingQuick(userId: string) {
    const rows = await this.prisma.breakLog.findMany({
      where: { userId, breakType: 'MEETING', source: QUICK_MEETING_SOURCE, meetingId: null, endAt: { not: null } },
      select: { id: true, startAt: true, endAt: true, durationMinutes: true, note: true },
      orderBy: { startAt: 'asc' },
    });
    return rows;
  }

  /**
   * The details asked on Resume. Records the meeting (ending earlier if the
   * person says so), creates their meeting ticket and sends it to their Team
   * Lead (or Manager) for approval.
   */
  async saveQuickDetails(userId: string, breakLogId: string, input: QuickMeetingDetailsInput) {
    const organizer = await this.actor(userId);
    const breakLog = await this.prisma.breakLog.findFirst({ where: { id: breakLogId, userId, breakType: 'MEETING' } });
    if (!breakLog) throw new NotFoundException('This quick meeting was not found.');
    if (!breakLog.endAt) throw new ConflictException('Resume work first, then add the meeting details.');
    if (breakLog.meetingId) {
      // Someone else in the meeting filled it in first and this one was joined to theirs.
      const joined = await this.prisma.meeting.findUnique({ where: { id: breakLog.meetingId } });
      if (joined && joined.organizerId !== userId) {
        return { meetingId: joined.id, ticketId: joined.ticketId, approvalStatus: joined.approvalStatus, approverName: null, filledByName: joined.organizerNameSnapshot };
      }
    }
    if (breakLog.meetingId || breakLog.source !== QUICK_MEETING_SOURCE) throw new ConflictException('This quick meeting already has its details.');

    const agenda = String(input.agenda ?? '').trim();
    if (agenda.length < 3 || agenda.length > 200) throw new BadRequestException('The agenda must be 3 to 200 characters.');
    const type = String(input.type ?? '').toUpperCase() as MeetingType;
    if (!MEETING_TYPES.includes(type)) throw new BadRequestException('Choose a meeting type.');
    const purpose = input.purpose ? String(input.purpose).toUpperCase() : null;
    if (purpose && !(MEETING_PURPOSES as readonly string[]).includes(purpose)) throw new BadRequestException('Choose a valid purpose.');

    let endedAt = breakLog.endAt;
    if (input.endedAt) {
      const requested = new Date(input.endedAt);
      if (Number.isNaN(requested.getTime())) throw new BadRequestException('Choose a valid end time.');
      if (requested.getTime() <= breakLog.startAt.getTime() || requested.getTime() > breakLog.endAt.getTime()) {
        throw new BadRequestException('The meeting must end after it started and no later than when you resumed.');
      }
      endedAt = requested;
    }

    const ids = [...new Set((input.participantIds ?? []).map(String))].filter((id) => id && id !== userId);
    const people = ids.length
      ? await this.prisma.user.findMany({ where: { id: { in: ids }, isActive: true }, select: { id: true, name: true } })
      : [];
    if (people.length !== ids.length) throw new BadRequestException('One or more selected people are not available.');
    const guestNames = this.cleanList(input.guestNames);
    const notes = this.cleanNotes(breakLog.note, input.notes && input.notes.trim() !== String(breakLog.note ?? '').trim() ? input.notes : null);

    // Approvers: picked in the form, else the meeting rule for everyone in it (owner, 9 Dec 2026).
    const approverIds = await this.pickApprovers(organizer, ids, input.approverIds);
    const approverPeople = approverIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: approverIds } }, select: { id: true, name: true } })
      : [];
    const durationMinutes = Math.max(0, Math.floor((endedAt.getTime() - breakLog.startAt.getTime()) / 60_000));
    const counterparty = people[0] ?? organizer;
    const now = new Date();

    const outcome = await this.prisma.$transaction(async (tx) => {
      // One quick-meeting save at a time, so two people filling in the same meeting at the
      // same moment can never make two meetings: the first to send wins (owner, 9 Dec 2026).
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('apex-quick-meeting-save'))`;

      // Already filled by someone else, with me (or someone I named) in it, at the same time?
      const existing = await tx.meeting.findFirst({
        where: {
          kind: 'QUICK',
          status: 'COMPLETED',
          organizerId: { not: userId },
          startedAt: { lt: endedAt },
          endedAt: { gt: breakLog.startAt },
          participants: { some: { userId: { in: [userId, ...ids] } } },
        },
        orderBy: { createdAt: 'asc' },
      });
      if (existing) {
        const claimed = await tx.breakLog.updateMany({
          where: { id: breakLog.id, meetingId: null, source: QUICK_MEETING_SOURCE },
          data: { meetingId: existing.id, endAt: endedAt, durationMinutes, source: QUICK_MEETING_RECORDED_SOURCE },
        });
        if (claimed.count === 0) throw new ConflictException('This quick meeting already has its details.');
        await tx.meetingParticipant.upsert({
          where: { meetingId_userId: { meetingId: existing.id, userId } },
          update: { status: 'ACCEPTED', joinedAt: breakLog.startAt, leftAt: endedAt },
          create: { meetingId: existing.id, userId, displayNameSnapshot: organizer.name, status: 'ACCEPTED', respondedAt: now, joinedAt: breakLog.startAt, leftAt: endedAt },
        });
        for (const person of people) {
          await tx.meetingParticipant.upsert({
            where: { meetingId_userId: { meetingId: existing.id, userId: person.id } },
            update: {},
            create: { meetingId: existing.id, userId: person.id, displayNameSnapshot: person.name, status: 'ACCEPTED', respondedAt: now },
          });
        }
        if (notes) {
          await tx.meeting.update({
            where: { id: existing.id },
            data: { notes: this.cleanNotes(existing.notes, `${organizer.name}: ${notes}`) },
          });
        }
        return { merged: existing, created: null, recorded: [] as { userId: string; mergedOwn: boolean }[] };
      }

      const created = await tx.meeting.create({
        data: {
          topic: agenda,
          kind: 'QUICK',
          meetingType: type,
          timingMode: 'IMMEDIATE',
          departmentId: organizer.departmentId,
          organizerId: userId,
          organizerNameSnapshot: organizer.name,
          counterpartyId: counterparty.id,
          counterpartyNameSnapshot: counterparty.name,
          visibility: people.length ? 'SHARED' : 'PERSONAL',
          createdByRole: this.roleOf(organizer),
          status: 'COMPLETED',
          requestedAt: breakLog.startAt,
          startedAt: breakLog.startAt,
          endedAt,
          plannedMinutes: durationMinutes || 1,
          purpose,
          guestNames,
          notes,
          approverIds,
          approvalStatus: approverIds.length ? 'PENDING' : 'NOT_REQUIRED',
          participants: {
            create: [{ userId, displayNameSnapshot: organizer.name, status: 'ACCEPTED', respondedAt: now, joinedAt: breakLog.startAt, leftAt: endedAt }],
          },
          approvalResponses: approverPeople.length ? {
            create: approverPeople.map((approver) => ({ approverId: approver.id, approverNameSnapshot: approver.name, status: 'PENDING' })),
          } : undefined,
        },
      });
      // Claim the break only if it is still waiting, so two saves can never record it twice.
      const claimed = await tx.breakLog.updateMany({
        where: { id: breakLog.id, meetingId: null, source: QUICK_MEETING_SOURCE },
        data: { meetingId: created.id, endAt: endedAt, durationMinutes, source: QUICK_MEETING_RECORDED_SOURCE },
      });
      if (claimed.count === 0) throw new ConflictException('This quick meeting already has its details.');

      // The people added: the meeting time goes into their day too (owner, 9 Dec 2026).
      const recorded: { userId: string; mergedOwn: boolean }[] = [];
      for (const person of people) {
        const time = await this.recordAddedPerson(tx, person.id, created.id, breakLog.startAt, endedAt);
        await tx.meetingParticipant.create({
          data: {
            meetingId: created.id,
            userId: person.id,
            displayNameSnapshot: person.name,
            status: 'ACCEPTED',
            respondedAt: now,
            joinedAt: time?.joinedAt ?? null,
            leftAt: time?.leftAt ?? null,
          },
        });
        if (time) recorded.push({ userId: person.id, mergedOwn: time.mergedOwn });
      }
      return { merged: null, created, recorded };
    });

    if (outcome.merged) {
      const merged = outcome.merged;
      return {
        meetingId: merged.id,
        ticketId: merged.ticketId,
        approvalStatus: merged.approvalStatus,
        approverName: null,
        filledByName: merged.organizerNameSnapshot,
      };
    }

    const meeting = outcome.created!;
    const ticketId = await createMeetingTicket(this.prisma, meeting as MeetingForTicket, [], people.map((p) => p.name));
    await Promise.all(approverIds.map((id) => this.notifications.create(
      id,
      'Quick meeting waiting for your approval',
      `${organizer.name} recorded a ${durationMinutes}-minute quick meeting: "${agenda}". Approve or reject it in Apex.`,
      NotificationType.INFO,
      meetingApprovalLink(meeting.id),
      meeting.id,
      'Meeting',
    ).catch(() => undefined)));
    await Promise.all(people.map((person) => {
      const entry = outcome.recorded.find((r) => r.userId === person.id);
      return this.notifications.create(
        person.id,
        'Added to a quick meeting',
        entry?.mergedOwn
          ? `${organizer.name} already filled in "${agenda}". Your quick meeting was added to it.`
          : `${organizer.name} added you to the quick meeting "${agenda}" (${durationMinutes} min).`,
        NotificationType.INFO,
        '/dashboard',
        meeting.id,
        'Meeting',
      ).catch(() => undefined);
    }));
    return {
      meetingId: meeting.id,
      ticketId,
      approvalStatus: meeting.approvalStatus,
      approverName: approverPeople.map((a) => a.name).join(', ') || null,
      filledByName: null,
    };
  }

  /**
   * Someone added to a quick meeting: their own unfilled quick meeting at the same time joins
   * this one; otherwise, if they were at work then with nothing else recorded, the meeting is
   * recorded in their day. Meeting time counts as work, so their hours do not change. Returns
   * null when no time is recorded for them (they are only named).
   */
  private async recordAddedPerson(tx: any, personId: string, meetingId: string, start: Date, end: Date) {
    const own = await tx.breakLog.findFirst({
      where: { userId: personId, breakType: 'MEETING', source: QUICK_MEETING_SOURCE, meetingId: null, endAt: { not: null, gt: start }, startAt: { lt: end } },
      orderBy: { startAt: 'asc' },
    });
    if (own) {
      await tx.breakLog.update({ where: { id: own.id }, data: { meetingId, source: QUICK_MEETING_RECORDED_SOURCE } });
      return { joinedAt: own.startAt as Date, leftAt: own.endAt as Date, mergedOwn: true };
    }
    const session = await tx.workSession.findFirst({
      where: {
        userId: personId,
        OR: [{ startWorkAt: { lte: start } }, { startWorkAt: null, loginAt: { lte: start } }],
        AND: [{ OR: [{ logoutAt: null }, { logoutAt: { gte: end } }] }],
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (!session) return null;
    const overlapping = await tx.breakLog.count({
      where: { userId: personId, startAt: { lt: end }, OR: [{ endAt: null }, { endAt: { gt: start } }] },
    });
    if (overlapping > 0) return null;
    await tx.breakLog.create({
      data: {
        userId: personId,
        workSessionId: session.id,
        breakType: 'MEETING',
        startAt: start,
        endAt: end,
        durationMinutes: Math.max(0, Math.floor((end.getTime() - start.getTime()) / 60_000)),
        meetingId,
        source: QUICK_MEETING_RECORDED_SOURCE,
        reason: 'Added to a quick meeting',
        warningStage: 'COMPLETE',
      },
    });
    return { joinedAt: start, leftAt: end, mergedOwn: false };
  }

  // ── Planned meetings that start later today ──────────────────────────────

  /**
   * Every minute: a reminder 5 minutes before a planned meeting, then at its
   * start time everyone who accepted (and the organiser) goes into the meeting.
   */
  @Cron('* * * * *', { name: 'planned-meeting-start', timeZone: COMPANY_CRON_TIMEZONE })
  async processPlannedMeetings(now: Date = new Date()) {
    try {
      await this.sendPlannedReminders(now);
      await this.startDuePlannedMeetings(now);
      await this.joinAcceptedNowWorking();
    } catch (error) {
      this.logger.warn(`Planned meetings could not be processed: ${error}`);
    }
  }

  private async sendPlannedReminders(now: Date) {
    const due = await this.prisma.meeting.findMany({
      where: { status: PLANNED_LATER_STATUS, timingMode: 'SCHEDULED', reminderSentAt: null, scheduledStartAt: { lte: new Date(now.getTime() + REMINDER_BEFORE_MS), gt: now } },
      include: { participants: { where: { status: { in: ['INVITED', 'ACCEPTED'] } }, select: { userId: true, status: true } } },
    });
    for (const meeting of due) {
      const claimed = await this.prisma.meeting.updateMany({ where: { id: meeting.id, reminderSentAt: null }, data: { reminderSentAt: now } });
      if (claimed.count === 0) continue;
      const at = formatInTimeZone(meeting.scheduledStartAt!, COMPANY_CRON_TIMEZONE, 'h:mm a');
      await Promise.all(meeting.participants.filter((p) => p.userId).map((p) => this.notifications.create(
        p.userId!,
        'Meeting in 5 minutes',
        p.status === 'INVITED'
          ? `"${meeting.topic}" starts at ${at}. Accept the invite to join.`
          : `"${meeting.topic}" starts at ${at}. Your work will pause for it then.`,
        NotificationType.INFO,
        '/dashboard',
        meeting.id,
        'Meeting',
      ).catch(() => undefined)));
    }
  }

  /** Every minute: accepted, not yet joined, meeting still running, and now at work → join. */
  private async joinAcceptedNowWorking() {
    const rows = await this.prisma.meetingParticipant.findMany({
      where: { status: 'ACCEPTED', joinedAt: null, userId: { not: null }, meeting: { status: 'IN_PROGRESS' } },
      select: { userId: true },
      distinct: ['userId'],
    });
    for (const row of rows) {
      const working = await this.prisma.workSession.findFirst({ where: { userId: row.userId!, logoutAt: null, status: { in: ['WORKING', 'IDLE'] } }, select: { id: true } });
      if (!working) continue;
      await this.joinAcceptedMeetings(row.userId!).catch(() => 0);
    }
  }

  private async startDuePlannedMeetings(now: Date) {
    const due = await this.prisma.meeting.findMany({
      where: { status: PLANNED_LATER_STATUS, timingMode: 'SCHEDULED', scheduledStartAt: { lte: now } },
      include: { participants: { where: { status: 'ACCEPTED' }, select: { id: true, userId: true } } },
    });
    for (const meeting of due) {
      const claimed = await this.prisma.meeting.updateMany({ where: { id: meeting.id, status: PLANNED_LATER_STATUS }, data: { status: 'IN_PROGRESS', startedAt: now } });
      if (claimed.count === 0) continue;
      let joined = 0;
      for (const participant of meeting.participants) {
        if (!participant.userId) continue;
        try {
          if (await this.joinNow(participant.userId, meeting.id)) {
            await this.prisma.meetingParticipant.update({ where: { id: participant.id }, data: { joinedAt: now } });
            joined++;
          }
        } catch (error) {
          this.logger.warn(`Could not start meeting ${meeting.id} for ${participant.userId}: ${error}`);
        }
      }
      if (joined === 0) {
        // Nobody who accepted was at work: the meeting cannot run, so nothing is recorded.
        await this.prisma.$transaction([
          this.prisma.meetingParticipant.updateMany({ where: { meetingId: meeting.id, status: 'INVITED' }, data: { status: 'REJECTED', respondedAt: now } }),
          this.prisma.meeting.update({ where: { id: meeting.id }, data: { status: 'CANCELLED', endedAt: now, approvalStatus: 'NOT_REQUIRED' } }),
        ]);
        await closeCancelledMeetingTicket(this.prisma, (meeting as any).ticketId ?? null);
        await this.notifications.create(
          meeting.organizerId,
          'Meeting not started',
          `"${meeting.topic}" did not start: nobody who accepted was at work at the start time.`,
          NotificationType.WARNING,
          '/dashboard',
          meeting.id,
          'Meeting',
        ).catch(() => undefined);
      }
    }
  }
}
