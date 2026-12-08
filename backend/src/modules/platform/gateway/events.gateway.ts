import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayInit,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Server, Socket } from 'socket.io';
import { resolveCorsOrigins } from '../../../shared/config/cors-origins';
import { TicketAccessService } from '../../../common/services/ticket-access.service';
import { USER_ROW_WITH_ROLE_AND_DEPARTMENT } from '../../../common/prisma/user-row-select';

// Keep Socket.IO and HTTP on the same exact-origin policy. A separate list
// previously omitted the dedicated staging frontend, so ordinary API calls
// could recover while live updates continued failing their handshake.
const WS_ORIGINS = resolveCorsOrigins();

/** WP-20 `sales-crm:changed` payload: event id, notification id, topics, popup flag. */
export interface SalesCrmChangedPayload {
  v: 1;
  id: string;
  n: string | null;
  t: string[];
  p: 0 | 1;
}

@WebSocketGateway({
  cors: { origin: WS_ORIGINS, credentials: true },
  transports: ['websocket', 'polling'],
})
export class EventsGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server: Server;
  private readonly logger = new Logger('EventsGateway');

  constructor(
    private jwtService: JwtService,
    private configService: ConfigService,
    @Optional() private prisma?: PrismaService,
    // Global provider (CommonModule). Optional so a gateway built without it
    // still works; ticket events then fail closed and go to nobody.
    @Optional() private ticketAccess?: TicketAccessService,
  ) {}

  afterInit() {
    this.logger.log('WebSocket Gateway initialized');
  }

  /** True when the account may hold a socket: active, not revoked, not separated. */
  private accountGate = async (userId: string, iat?: number): Promise<boolean> => {
    if (!this.prisma) return true;
    const user: any = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isActive: true, isSystemAccount: true, sessionsRevokedAt: true, accessEndsAt: true },
    });
    if (!user || !user.isActive || user.isSystemAccount) return false;
    if (user.sessionsRevokedAt && (typeof iat !== 'number' || iat < Math.floor(user.sessionsRevokedAt.getTime() / 1000))) return false;
    if (user.accessEndsAt && user.accessEndsAt.getTime() <= Date.now()) return false;
    return true;
  };

  /** Drops every live socket of a user (separation, deactivation, revocation). */
  disconnectUser(userId: string) {
    try {
      this.server?.in(`user:${userId}`).disconnectSockets(true);
    } catch (err: any) {
      this.logger.warn(`disconnectUser failed for ${userId}: ${err?.message ?? err}`);
    }
  }

  async handleConnection(client: Socket) {
    try {
      const token =
        client.handshake.auth?.token ||
        (client.handshake.headers?.authorization as string)?.replace('Bearer ', '');

      if (!token) {
        client.disconnect();
        return;
      }

      // SECURITY: No fallback — same rule as auth.module.ts (Stage 1 fix).
      // A missing JWT_SECRET means main.ts already exited; reaching here would
      // be a serious bypass. Throw so the WS handshake fails safely.
      const jwtSecret = this.configService.get<string>('JWT_SECRET');
      if (!jwtSecret) throw new Error('JWT_SECRET not configured');
      const payload = this.jwtService.verify<{ sub: string; email: string; iat?: number }>(token, {
        secret: jwtSecret,
      });

      // Same account checks as the HTTP JWT strategy: an inactive, revoked or
      // separated account keeps no live socket (Phase 4, issue 4).
      if (this.accountGate && !(await this.accountGate(payload.sub, payload.iat))) {
        client.disconnect(true);
        return;
      }

      client.data.userId = payload.sub;
      client.join(`user:${payload.sub}`);
      this.logger.log(`Connected: ${payload.sub} (${client.id})`);
    } catch {
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Disconnected: ${client.id}`);
  }

  // ── Ticket events go only to users who may VIEW the ticket ────────────────
  //
  // These used to be server.emit(...), so every signed-in socket received every
  // new ticket (title, description, people, latest comment) and every status
  // change, whatever the API would let that user see. The audience now comes
  // from the same rule the API uses, TicketAccessService.canViewTicket; no
  // visibility rule is restated here.

  /** The user ids currently holding at least one authenticated socket. */
  private connectedUserIds(): string[] {
    const sockets = this.server?.sockets?.sockets;
    if (!sockets) return [];
    const ids = new Set<string>();
    for (const [, client] of sockets) {
      const userId = (client as Socket).data?.userId;
      if (userId) ids.add(userId);
    }
    return [...ids];
  }

  /**
   * The connected users allowed to view this ticket. Only connected users can
   * receive anything, so this narrows the candidates; it never widens them.
   * Fails closed: on any error nobody is told, and clients catch up through
   * their normal refetches.
   */
  private async ticketAudience(ticketId: string): Promise<string[]> {
    try {
      if (!this.prisma || !this.ticketAccess) return [];
      const userIds = this.connectedUserIds();
      if (userIds.length === 0) return [];
      // Same shape AccessPolicyService.hydrateUser loads for the API, without
      // the base64 photo: this runs for every connected user on every event.
      const users = await this.prisma.user.findMany({
        where: { id: { in: userIds } },
        select: USER_ROW_WITH_ROLE_AND_DEPARTMENT,
      });
      const allowed: string[] = [];
      // shortcut: one canViewTicket query per connected user per event; batch the scope check if live users reach several hundred.
      for (const user of users) {
        // One user's failed check skips only that user; the rest still hear.
        try {
          if (await this.ticketAccess.canViewTicket(user, ticketId)) allowed.push(user.id);
        } catch (err: any) {
          this.logger.warn(`Skipping user ${user.id} for ticket ${ticketId}: access check failed: ${err?.message}`);
        }
      }
      return allowed;
    } catch (err: any) {
      this.logger.error(`Could not resolve the audience for ticket ${ticketId}; emitting to nobody: ${err?.message}`);
      return [];
    }
  }

  // Callers fire these without awaiting, so this must never reject.
  private async emitToTicketAudience(ticketId: string, event: string, payload: any) {
    try {
      if (!ticketId) return;
      for (const userId of await this.ticketAudience(ticketId)) {
        this.server?.to(`user:${userId}`).emit(event, payload);
      }
    } catch (err: any) {
      this.logger.error(`Failed to emit ${event} for ticket ${ticketId}: ${err?.message}`);
    }
  }

  /** Sent only to users who may view this ticket. Payload unchanged. */
  async emitTicketCreated(ticket: any) {
    await this.emitToTicketAudience(ticket?.id, 'ticket:created', { ticket });
  }

  /** Sent only to users who may view this ticket. Payload unchanged. */
  async emitTicketStatusChanged(ticketId: string, newStatus: string, updatedBy: string) {
    await this.emitToTicketAudience(ticketId, 'ticket:status_changed', { ticketId, newStatus, updatedBy });
  }

  /** Send a notification only to the target user's room */
  emitNotificationToUser(userId: string, notification: any) {
    this.server.to(`user:${userId}`).emit('notification:new', { notification });
  }

  /**
   * WP-20: Sales CRM "something changed" signal, sent only to the user's own
   * authenticated room. The payload holds ids and topics only; clients refetch
   * through the authorized API.
   */
  emitSalesCrmChanged(userId: string, payload: SalesCrmChangedPayload) {
    this.server?.to(`user:${userId}`).emit('sales-crm:changed', payload);
  }

  /** WP-20: the user's Sales CRM access changed; the client refreshes its entitlement. */
  emitSalesCrmAccessChanged(userId: string) {
    this.server?.to(`user:${userId}`).emit('sales-crm:access-changed', { v: 1 });
  }

  /** Keep a break alarm in sync across every open device for the same account. */
  emitBreakWarningChanged(userId: string, breakLogId: string) {
    this.server.to(`user:${userId}`).emit('break-warning:changed', { breakLogId });
  }

  /** Notify the leave owner about an approval/rejection decision */
  emitLeaveStatusChanged(leaveId: string, status: string, userId: string) {
    this.server.to(`user:${userId}`).emit('leave:status_changed', { leaveId, status });
  }
}
