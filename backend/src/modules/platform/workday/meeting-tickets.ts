import { Logger } from '@nestjs/common';
import { ApprovalState, TicketCategory, TicketStatus, TicketType, type PrismaClient } from '@prisma/client';
import { formatInTimeZone } from 'date-fns-tz';
import { COMPANY_CRON_TIMEZONE as COMPANY_TIMEZONE } from '../../../common/constants/company-time.constants';

/**
 * Meeting tickets (agreed 2026-11-25): every recorded meeting becomes one
 * ticket so it is visible and approved like other work.
 *
 * - A quick meeting gets its own ticket for the person who took it.
 * - A planned meeting gets one shared ticket: the organiser owns it and every
 *   attendee who joined is on it.
 *
 * The ticket's stored status stays Done so it never runs a work clock, never
 * goes overdue and stays off the board; screens show the meeting's own stage
 * instead: Open → In progress → Approved / Rejected (owner, 9 Dec 2026).
 * A planned meeting's ticket is made when it is booked (approval not asked
 * yet); when the meeting ends it is filled in and sent for approval.
 */
const logger = new Logger('MeetingTickets');

const TYPE_LABEL: Record<string, string> = {
  ONE_ON_ONE: 'One-on-one',
  INTERNAL: 'Internal',
  EXTERNAL: 'External',
  CUSTOM: 'Custom',
};
const PURPOSE_LABEL: Record<string, string> = {
  REVIEW: 'Review',
  PLANNING: 'Planning',
  TRAINING: 'Training / knowledge share',
  CLIENT: 'Client',
  STATUS_UPDATE: 'Status update',
  OTHER: 'Other',
};

type Db = Pick<PrismaClient, '$transaction' | '$queryRaw' | 'ticket' | 'meeting' | 'ticketAssignee'>;

export interface MeetingForTicket {
  id: string;
  kind: string;
  topic: string;
  meetingType: string;
  purpose: string | null;
  clientName: string | null;
  guestNames: string | null;
  organizerId: string;
  departmentId: string | null;
  approverIds: string[];
  approvalStatus: string;
  startedAt: Date | null;
  endedAt: Date | null;
  ticketId: string | null;
}

function minutesBetween(start: Date | null, end: Date | null): number {
  if (!start || !end) return 0;
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 60_000));
}

/** The ticket text: everything the approver needs, in plain lines. */
/** Where a meeting-approval notification opens: that meeting's Approve / Reject card. */
export function meetingApprovalLink(meetingId: string): string {
  return `/dashboard?meetingApproval=${encodeURIComponent(meetingId)}`;
}

export function meetingTicketDescription(meeting: MeetingForTicket, attendeeNames: string[]): string {
  const time = (value: Date | null) => (value ? formatInTimeZone(value, COMPANY_TIMEZONE, 'd MMM yyyy, h:mm a') : '—');
  const lines = [
    `${meeting.kind === 'QUICK' ? 'Quick' : 'Planned'} meeting`,
    `Agenda: ${meeting.topic}`,
    `Type: ${TYPE_LABEL[meeting.meetingType] ?? meeting.meetingType}`,
  ];
  if (meeting.purpose) lines.push(`Purpose: ${PURPOSE_LABEL[meeting.purpose] ?? meeting.purpose}`);
  if (attendeeNames.length) lines.push(`With: ${attendeeNames.join(', ')}`);
  if (meeting.clientName) lines.push(`Client: ${meeting.clientName}`);
  if (meeting.guestNames) lines.push(`Outside Apex: ${meeting.guestNames}`);
  lines.push(`Time: ${time(meeting.startedAt)} – ${time(meeting.endedAt)} (${minutesBetween(meeting.startedAt, meeting.endedAt)} min)`);
  return lines.join('\n');
}

/**
 * Creates the meeting's ticket once and links it. Safe to call twice: a
 * meeting that already has a ticket is left as it is. Never throws, so a
 * ticket problem cannot undo the recorded meeting time.
 */
export async function createMeetingTicket(
  prisma: Db,
  meeting: MeetingForTicket,
  assigneeIds: string[],
  attendeeNames: string[],
  opts: { booked?: boolean } = {},
): Promise<string | null> {
  if (meeting.ticketId) return meeting.ticketId;
  const owners = [...new Set([meeting.organizerId, ...assigneeIds])];
  // Booked but not held yet: nothing to approve or close.
  const approvalNeeded = !opts.booked && meeting.approvalStatus === 'PENDING';
  const decided = !opts.booked && (meeting.approvalStatus === 'APPROVED' || meeting.approvalStatus === 'NOT_REQUIRED');
  const now = new Date();
  const title = `Meeting: ${meeting.topic}`.slice(0, 200);
  const description = meetingTicketDescription(meeting, attendeeNames);

  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const fresh = await tx.meeting.findUnique({ where: { id: meeting.id }, select: { ticketId: true } });
        if (fresh?.ticketId) return fresh.ticketId;
        // Same TKT-<n> numbering as every other ticket (high-water mark, retried on a clash).
        const rows = await tx.$queryRaw<Array<{ max: number }>>`
          SELECT COALESCE(MAX(CAST(SUBSTRING("ticketId" FROM 5) AS INTEGER)), 0)::int AS max
          FROM "tickets"
          WHERE "ticketId" ~ '^TKT-[0-9]+$'
        `;
        const ticketId = `TKT-${String(Number(rows?.[0]?.max ?? 0) + 1 + attempt).padStart(3, '0')}`;
        const ticket = await tx.ticket.create({
          data: {
            ticketId,
            title,
            description,
            category: TicketCategory.OPERATIONS,
            type: TicketType.TASK,
            status: TicketStatus.DONE,
            departmentId: meeting.departmentId,
            assignedToId: meeting.organizerId,
            createdById: meeting.organizerId,
            approvalState: approvalNeeded ? ApprovalState.PENDING : decided ? ApprovalState.APPROVED : ApprovalState.NONE,
            approverId: meeting.approverIds[0] ?? null,
            approvalRequestedAt: approvalNeeded ? now : null,
            approvedAt: decided ? now : null,
            closedAt: decided ? now : null,
            assignees: { create: owners.map((userId) => ({ userId })) },
          },
          select: { id: true },
        });
        await tx.meeting.update({ where: { id: meeting.id }, data: { ticketId: ticket.id } });
        return ticket.id;
      });
    } catch (error: any) {
      if (error?.code === 'P2002' && String(error?.meta?.target ?? '').includes('ticketId')) continue;
      logger.warn(`Meeting ticket for ${meeting.id} could not be created: ${error?.message ?? error}`);
      return null;
    }
  }
  logger.warn(`Meeting ticket for ${meeting.id}: no free ticket number after 10 tries`);
  return null;
}

/** Mirrors the meeting's final approval onto its ticket. */
export async function syncMeetingTicketApproval(prisma: Pick<PrismaClient, 'ticket'>, ticketId: string | null, approvalStatus: string) {
  if (!ticketId) return;
  const now = new Date();
  if (approvalStatus === 'APPROVED') {
    await prisma.ticket.update({
      where: { id: ticketId },
      data: { approvalState: ApprovalState.APPROVED, approvedAt: now, closedAt: now, status: TicketStatus.DONE },
    }).catch(() => undefined);
  } else if (approvalStatus === 'REJECTED') {
    await prisma.ticket.update({
      where: { id: ticketId },
      data: { approvalState: ApprovalState.REJECTED, rejectedAt: now, closedAt: now, status: TicketStatus.CLOSED },
    }).catch(() => undefined);
  }
}

/** A planned meeting that was cancelled before it ran: its booked ticket is closed, nothing to approve. */
export async function closeCancelledMeetingTicket(prisma: Pick<PrismaClient, 'ticket'>, ticketId: string | null) {
  if (!ticketId) return;
  await prisma.ticket.update({
    where: { id: ticketId },
    data: { approvalState: ApprovalState.NONE, approvalRequestedAt: null, closedAt: new Date() },
  }).catch(() => undefined);
}

/**
 * Builds the shared ticket for a planned meeting that has just completed:
 * everyone who actually joined is on it. A ticket made at booking is filled in
 * (people, time) and sent for approval.
 */
export async function createPlannedMeetingTicket(prisma: Db & Pick<PrismaClient, 'meetingParticipant'>, meetingId: string) {
  const meeting = await prisma.meeting.findUnique({ where: { id: meetingId } });
  if (!meeting || meeting.status !== 'COMPLETED') return null;
  const joined = await prisma.meetingParticipant.findMany({
    where: { meetingId, joinedAt: { not: null } },
    select: { userId: true, displayNameSnapshot: true },
  });
  const others = joined.filter((p) => p.userId !== meeting.organizerId);
  if (meeting.ticketId) {
    const now = new Date();
    const pending = meeting.approvalStatus === 'PENDING';
    const decided = meeting.approvalStatus === 'APPROVED' || meeting.approvalStatus === 'NOT_REQUIRED';
    try {
      await prisma.ticket.update({
        where: { id: meeting.ticketId },
        data: {
          description: meetingTicketDescription(meeting as MeetingForTicket, others.map((p) => p.displayNameSnapshot)),
          approvalState: pending ? ApprovalState.PENDING : decided ? ApprovalState.APPROVED : ApprovalState.NONE,
          approverId: meeting.approverIds[0] ?? null,
          approvalRequestedAt: pending ? now : null,
          approvedAt: decided ? now : null,
          closedAt: decided ? now : null,
        },
      });
      const ids = joined.map((p) => p.userId).filter((id): id is string => Boolean(id));
      if (ids.length) await prisma.ticketAssignee.createMany({ data: ids.map((userId) => ({ ticketId: meeting.ticketId!, userId })), skipDuplicates: true });
    } catch (error: any) {
      logger.warn(`Meeting ticket ${meeting.ticketId} could not be updated: ${error?.message ?? error}`);
    }
    return meeting.ticketId;
  }
  return createMeetingTicket(
    prisma,
    meeting as MeetingForTicket,
    joined.map((p) => p.userId).filter((id): id is string => Boolean(id)),
    others.map((p) => p.displayNameSnapshot),
  );
}
