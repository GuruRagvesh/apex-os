import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayInit,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Server, Socket } from 'socket.io';

const WS_ORIGINS = [
  'http://localhost:3000',    // local frontend dev server
  process.env.FRONTEND_URL,  // production / staging frontend URL
].filter(Boolean) as string[];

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
  ) {}

  afterInit() {
    this.logger.log('WebSocket Gateway initialized');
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
      const payload = this.jwtService.verify<{ sub: string; email: string }>(token, {
        secret: jwtSecret,
      });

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

  /** Broadcast to every connected client */
  emitTicketCreated(ticket: any) {
    this.server?.emit('ticket:created', { ticket });
  }

  /** Broadcast status change to everyone (kanban/list pages update live) */
  emitTicketStatusChanged(ticketId: string, newStatus: string, updatedBy: string) {
    this.server?.emit('ticket:status_changed', { ticketId, newStatus, updatedBy });
  }

  /** Send a notification only to the target user's room */
  emitNotificationToUser(userId: string, notification: any) {
    this.server.to(`user:${userId}`).emit('notification:new', { notification });
  }

  /** Notify the leave owner about an approval/rejection decision */
  emitLeaveStatusChanged(leaveId: string, status: string, userId: string) {
    this.server.to(`user:${userId}`).emit('leave:status_changed', { leaveId, status });
  }

  /**
   * Is anybody actually listening as this user right now.
   *
   * Asked before a reminder is delivered so a hand-off into an empty room is
   * reported as what it is. Emitting into nothing always "succeeds", and a
   * subsystem whose entire purpose is making sure somebody hears an alarm must
   * not record that as a delivery.
   */
  async hasUserConnection(userId: string): Promise<boolean> {
    if (!this.server) return false;
    const sockets = await this.server.in(`user:${userId}`).fetchSockets();
    return sockets.length > 0;
  }

  /**
   * A workday reminder, on its own channel.
   *
   * Deliberately NOT 'notification:new'. That event means a row was written to
   * the Notification table and belongs in the bell menu; a reminder is
   * transient delivery state that the client must be able to dedupe, re-render
   * and dismiss on its own terms. Overloading one event would have made every
   * re-delivery of an at-least-once alarm look like a second unread item.
   */
  emitWorkdayReminder(userId: string, reminder: any) {
    this.server?.to(`user:${userId}`).emit('workday:reminder', { reminder });
  }

  /** Tell every device of this user that a reminder is finished with. */
  emitWorkdayReminderResolved(userId: string, payload: { reminderId: string; action: string }) {
    this.server?.to(`user:${userId}`).emit('workday:reminder_resolved', payload);
  }
}
