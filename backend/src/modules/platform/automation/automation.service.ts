import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PrismaService } from '../../../prisma/prisma.service';
import { NotificationType } from '@prisma/client';

// Overdue ticket alerts live in OverdueAlertsService.
@Injectable()
export class AutomationService {
  private readonly logger = new Logger('AutomationService');

  constructor(
    private prisma: PrismaService,
  ) {}

  // ── Ticket assigned ─────────────────────────────────────────────────────────
  @OnEvent('ticket.assigned', { async: true })
  async onTicketAssigned({ ticket, assigneeId, assignedBy }: {
    ticket: any;
    assigneeId: string;
    assignedBy: string;
  }) {
    try {
      // In-app notification for the new assignee
      await this.prisma.notification.create({
        data: {
          userId:  assigneeId,
          title:   `New ticket assigned: ${ticket.ticketId}`,
          message: ticket.title,
          type:    NotificationType.INFO,
          isRead:  false,
          link:    `/tickets/${ticket.id}`,
        },
      });

      this.logger.log(`[automation] ticket.assigned → notified user ${assigneeId}`);
    } catch (err) {
      this.logger.error(`[automation] onTicketAssigned failed: ${err}`);
    }
  }

  // ── Status changed ───────────────────────────────────────────────────────────
  @OnEvent('ticket.status_changed', { async: true })
  async onStatusChanged({ ticket, oldStatus, newStatus, userId }: {
    ticket:    any;
    oldStatus: string;
    newStatus: string;
    userId:    string;
  }) {
    try {
      // Activity log
      await this.prisma.activityLog.create({
        data: {
          userId,
          action:     'STATUS_CHANGED',
          entityType: 'TICKET',
          entityId:   ticket.id,
          details:    { from: oldStatus, to: newStatus, ticketId: ticket.ticketId },
        },
      });

      // If resolved — notify reporter (if different from the resolver)
      if (newStatus === 'DONE' && ticket.createdById && ticket.createdById !== userId) {
        await this.prisma.notification.create({
          data: {
            userId:  ticket.createdById,
            title:   `Ticket resolved: ${ticket.ticketId}`,
            message: `${ticket.title} has been marked Done`,
            type:    NotificationType.SUCCESS,
            isRead:  false,
            link:    `/tickets/${ticket.id}`,
          },
        });
      }

      this.logger.log(
        `[automation] ticket.status_changed ${ticket.ticketId}: ${oldStatus} → ${newStatus}`,
      );
    } catch (err) {
      this.logger.error(`[automation] onStatusChanged failed: ${err}`);
    }
  }

  // ── Ticket created ───────────────────────────────────────────────────────────
  @OnEvent('ticket.created', { async: true })
  async onTicketCreated({ ticket, userId }: { ticket: any; userId: string }) {
    try {
      await this.prisma.activityLog.create({
        data: {
          userId,
          action:     'TICKET_CREATED',
          entityType: 'TICKET',
          entityId:   ticket.id,
          details:    {
            ticketId: ticket.ticketId,
            title:    ticket.title,
            priority: ticket.priority,
            dept:     ticket.department?.name,
          },
        },
      });

      this.logger.log(`[automation] ticket.created → logged ${ticket.ticketId}`);
    } catch (err) {
      this.logger.error(`[automation] onTicketCreated failed: ${err}`);
    }
  }
}
