import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../../../../prisma/prisma.service';
import { EmailService } from '../../../platform/email/email.service';
import { EventLoggerService } from '../../../../common/services/event-logger.service';
import { COMPANY_CRON_TIMEZONE } from '../../../../common/constants/company-time.constants';

/** One message for every unusable link, so a guess reveals nothing. */
export const INVITATION_INVALID = 'This link is invalid or has expired. Ask your administrator to send a new one.';

export const INVITATION_EVENTS = {
  CREATED: 'INVITATION_CREATED',
  RESENT: 'INVITATION_RESENT',
  ACCEPTED: 'INVITATION_ACCEPTED',
  EXPIRED: 'INVITATION_EXPIRED',
  REVOKED: 'INVITATION_REVOKED',
  EMAIL_FAILED: 'INVITATION_EMAIL_FAILED',
} as const;

/** What the welcome email says about Sales CRM. Already decided by the caller. */
export interface WelcomeCrmLine {
  /** Human labels of the functions, e.g. "Sales, Follow-up". */
  functions: string;
  /** Company-date the access starts, when it is scheduled. */
  startsOn?: string | null;
}

export interface InvitationDelivery {
  invitationId: string;
  expiresAt: Date;
  deliveryStatus: 'SENT' | 'FAILED' | 'SKIPPED';
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function frontendBaseUrl(): string | null {
  const raw = (process.env.FRONTEND_URL || '').trim().replace(/\/$/, '');
  return /^https?:\/\//.test(raw) ? raw : null;
}

/**
 * Invitation-first onboarding (Phase 0C). An administrator creates the account
 * without a password; the person receives one welcome email with a single-use
 * link and chooses their own password.
 *
 * Token rules: 32 random bytes (base64url), only the SHA-256 hash is stored,
 * single use, expiring, revocable, and a resend revokes every older link. The
 * raw token is never logged, stored or returned by any API: it exists only in
 * the outgoing email. The link carries the token in the URL fragment so it is
 * not sent to servers or written to access logs.
 */
@Injectable()
export class UserInvitationsService {
  private readonly logger = new Logger(UserInvitationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly eventLogger: EventLoggerService,
  ) {}

  ttlMs(): number {
    const hours = Number(process.env.USER_INVITATION_TTL_HOURS);
    const safe = Number.isFinite(hours) && hours >= 1 && hours <= 24 * 14 ? hours : 72;
    return safe * 60 * 60 * 1000;
  }

  /** A random password nobody knows. Only its hash is stored; it is never shown, returned, logged or emailed. */
  async unusablePasswordHash(): Promise<string> {
    return bcrypt.hash(randomBytes(48).toString('base64url'), 10);
  }

  // ── Issue / resend / revoke ────────────────────────────────────────────────

  /**
   * Revokes every open link for the user and issues a new one, then sends the
   * welcome email. Email failure never rolls back the account: the invitation
   * is kept with deliveryStatus FAILED and an administrator can resend.
   */
  async issue(userId: string, actorId: string | null, options: { resend?: boolean; crm?: WelcomeCrmLine | null } = {}): Promise<InvitationDelivery> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, isActive: true, isSystemAccount: true, employmentState: true, scheduledActivationOn: true, accessEndsAt: true, passwordSetupRequired: true },
    });
    if (!user) throw new NotFoundException('User not found');
    if (!this.accountCanAccept(user)) {
      throw new BadRequestException({ message: `${user.name}'s account is not active, so no invitation can be sent.`, code: 'INVITATION_ACCOUNT_INACTIVE' });
    }
    if (!user.passwordSetupRequired) {
      throw new ConflictException({ message: `${user.name} has already set up their password.`, code: 'INVITATION_NOT_NEEDED' });
    }

    const token = randomBytes(32).toString('base64url');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.ttlMs());
    const { invitation, revokedIds } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;
      const open = await tx.userInvitation.findMany({ where: { userId, status: 'ACTIVE' }, select: { id: true } });
      if (open.length) {
        await tx.userInvitation.updateMany({
          where: { id: { in: open.map((o) => o.id) }, status: 'ACTIVE' },
          data: { status: 'REVOKED', revokedAt: now, revokedReason: 'SUPERSEDED' },
        });
      }
      const created = await tx.userInvitation.create({
        data: { userId, tokenHash: hashInvitationToken(token), status: 'ACTIVE', expiresAt, createdById: actorId },
        select: { id: true },
      });
      return { invitation: created, revokedIds: open.map((o) => o.id) };
    });

    for (const id of revokedIds) {
      this.audit(actorId ?? userId, userId, INVITATION_EVENTS.REVOKED, { invitationId: id, reason: 'SUPERSEDED' });
    }
    this.audit(actorId ?? userId, userId, options.resend ? INVITATION_EVENTS.RESENT : INVITATION_EVENTS.CREATED, { invitationId: invitation.id, expiresAt: expiresAt.toISOString() });

    const deliveryStatus = await this.sendWelcome(user, token, expiresAt, options.crm ?? null);
    await this.prisma.userInvitation.update({
      where: { id: invitation.id },
      data: { deliveryStatus, sentAt: deliveryStatus === 'SENT' ? new Date() : null },
    }).catch(() => {});
    if (deliveryStatus !== 'SENT') {
      this.audit(actorId ?? userId, userId, INVITATION_EVENTS.EMAIL_FAILED, { invitationId: invitation.id, deliveryStatus });
    }
    return { invitationId: invitation.id, expiresAt, deliveryStatus };
  }

  async revoke(userId: string, actorId: string, reason: string) {
    const now = new Date();
    const open = await this.prisma.userInvitation.findMany({ where: { userId, status: 'ACTIVE' }, select: { id: true } });
    if (!open.length) return { revoked: 0 };
    await this.prisma.userInvitation.updateMany({
      where: { id: { in: open.map((o) => o.id) }, status: 'ACTIVE' },
      data: { status: 'REVOKED', revokedAt: now, revokedReason: reason },
    });
    for (const o of open) this.audit(actorId, userId, INVITATION_EVENTS.REVOKED, { invitationId: o.id, reason });
    return { revoked: open.length };
  }

  /** Admin view. Never includes the token or its hash. */
  async status(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, passwordSetupRequired: true } });
    if (!user) throw new NotFoundException('User not found');
    const latest = await this.prisma.userInvitation.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: { status: true, expiresAt: true, createdAt: true, sentAt: true, deliveryStatus: true, acceptedAt: true, revokedAt: true },
    });
    const expired = latest?.status === 'ACTIVE' && latest.expiresAt.getTime() <= Date.now();
    return {
      setupRequired: user.passwordSetupRequired,
      invitation: latest ? { ...latest, status: expired ? 'EXPIRED' : latest.status } : null,
    };
  }

  // ── Public (token holder) ─────────────────────────────────────────────────

  /** Checks a link without using it. Shows only the person's own name and email. */
  async validate(rawToken: unknown) {
    const found = await this.findUsable(rawToken);
    return { valid: true, name: found.user.name, email: found.user.email, expiresAt: found.invitation.expiresAt };
  }

  /**
   * Uses the link: sets the person's chosen password and marks the link used
   * in one transaction. The conditional update makes a second use, or two
   * simultaneous uses, fail closed.
   */
  async accept(rawToken: unknown, password: unknown, confirmPassword: unknown) {
    if (typeof password !== 'string' || password.length < 8 || password.length > 128 || password.trim().length === 0) {
      throw new BadRequestException('Password must be between 8 and 128 characters and cannot be blank.');
    }
    if (password !== confirmPassword) throw new BadRequestException('The two passwords do not match.');
    const found = await this.findUsable(rawToken);
    const hashed = await bcrypt.hash(password, 12);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.userInvitation.updateMany({
        where: { id: found.invitation.id, status: 'ACTIVE', expiresAt: { gt: now } },
        data: { status: 'ACCEPTED', acceptedAt: now },
      });
      if (claimed.count !== 1) throw new BadRequestException(INVITATION_INVALID);
      await tx.userInvitation.updateMany({
        where: { userId: found.user.id, status: 'ACTIVE' },
        data: { status: 'REVOKED', revokedAt: now, revokedReason: 'SETUP_COMPLETED' },
      });
      const updated = await tx.user.updateMany({
        where: { id: found.user.id, passwordSetupRequired: true },
        data: { password: hashed, passwordSetupRequired: false, mustChangePassword: false },
      });
      if (updated.count !== 1) throw new BadRequestException(INVITATION_INVALID);
    });
    this.audit(found.user.id, found.user.id, INVITATION_EVENTS.ACCEPTED, { invitationId: found.invitation.id });
    const startsOn = found.user.employmentState === 'SCHEDULED_TO_JOIN' && found.user.scheduledActivationOn
      ? found.user.scheduledActivationOn.toISOString().slice(0, 10)
      : null;
    return {
      message: startsOn ? `Your password is set. You can sign in from ${startsOn}.` : 'Your password is set. You can now sign in.',
      startsOn,
    };
  }

  /** Marks overdue links EXPIRED so the audit trail shows it. Idempotent. */
  @Cron('15 * * * *', { timeZone: COMPANY_CRON_TIMEZONE })
  async expireOverdue(now: Date = new Date()) {
    try {
      const overdue = await this.prisma.userInvitation.findMany({
        where: { status: 'ACTIVE', expiresAt: { lte: now } },
        select: { id: true, userId: true },
        take: 500,
      });
      for (const row of overdue) {
        const done = await this.prisma.userInvitation.updateMany({ where: { id: row.id, status: 'ACTIVE' }, data: { status: 'EXPIRED' } });
        if (done.count === 1) this.audit(row.userId, row.userId, INVITATION_EVENTS.EXPIRED, { invitationId: row.id });
      }
      return { expired: overdue.length };
    } catch (error: any) {
      this.logger.warn(`Invitation expiry sweep failed: ${error?.message}`);
      return { expired: 0 };
    }
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  private accountCanAccept(user: { isActive: boolean; isSystemAccount?: boolean | null; employmentState?: string | null; accessEndsAt?: Date | null }): boolean {
    if (user.isSystemAccount) return false;
    if (user.accessEndsAt && user.accessEndsAt.getTime() <= Date.now()) return false;
    if (user.employmentState === 'SCHEDULED_TO_JOIN') return true;
    return user.isActive && (user.employmentState == null || user.employmentState === 'ACTIVE');
  }

  private async findUsable(rawToken: unknown) {
    if (typeof rawToken !== 'string' || rawToken.length < 20 || rawToken.length > 200 || !/^[A-Za-z0-9_-]+$/.test(rawToken)) {
      throw new BadRequestException(INVITATION_INVALID);
    }
    const invitation = await this.prisma.userInvitation.findUnique({
      where: { tokenHash: hashInvitationToken(rawToken) },
      select: { id: true, userId: true, status: true, expiresAt: true },
    });
    if (!invitation || invitation.status !== 'ACTIVE') throw new BadRequestException(INVITATION_INVALID);
    if (invitation.expiresAt.getTime() <= Date.now()) {
      const done = await this.prisma.userInvitation.updateMany({ where: { id: invitation.id, status: 'ACTIVE' }, data: { status: 'EXPIRED' } });
      if (done.count === 1) this.audit(invitation.userId, invitation.userId, INVITATION_EVENTS.EXPIRED, { invitationId: invitation.id });
      throw new BadRequestException(INVITATION_INVALID);
    }
    const user = await this.prisma.user.findUnique({
      where: { id: invitation.userId },
      select: { id: true, name: true, email: true, isActive: true, isSystemAccount: true, employmentState: true, scheduledActivationOn: true, accessEndsAt: true, passwordSetupRequired: true },
    });
    // Archived, deactivated or exited after the link was sent: the link is dead.
    if (!user || !user.passwordSetupRequired || !this.accountCanAccept(user)) throw new BadRequestException(INVITATION_INVALID);
    return { invitation, user };
  }

  private async sendWelcome(
    user: { name: string; email: string; employmentState?: string | null; scheduledActivationOn?: Date | null },
    token: string,
    expiresAt: Date,
    crm: WelcomeCrmLine | null,
  ): Promise<'SENT' | 'FAILED' | 'SKIPPED'> {
    const base = frontendBaseUrl();
    if (!base) {
      this.logger.warn('Welcome invitation not sent: FRONTEND_URL is not configured.');
      return 'SKIPPED';
    }
    const url = `${base}/set-password#token=${token}`;
    const startsOn = user.employmentState === 'SCHEDULED_TO_JOIN' && user.scheduledActivationOn
      ? user.scheduledActivationOn.toISOString().slice(0, 10) : null;
    const expiresText = expiresAt.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
    const crmHtml = crm
      ? `<p>You have also been given access to the <strong>Sales CRM</strong> workspace${crm.startsOn ? `, starting ${escapeHtml(crm.startsOn)}` : ''}. After signing in, choose Sales CRM from the workspace menu.${crm.functions ? ` Your functions: ${escapeHtml(crm.functions)}.` : ''}</p>`
      : '';
    const body = `<p>Hi ${escapeHtml(user.name)},</p>`
      + '<p>An Apex OS account has been created for you. Use the button below to choose your own password. The link works once.</p>'
      + (startsOn ? `<p>Your account starts on <strong>${escapeHtml(startsOn)}</strong>. You can set your password now and sign in from that date.</p>` : '')
      + crmHtml
      + `<p>This link expires on ${escapeHtml(expiresText)}. If it has expired, ask your administrator to send a new one.</p>`
      + '<p>Apex OS will never ask for your password by email.</p>';
    try {
      const sent = await this.email.sendWelcomeInvitation(user.email, {
        title: 'Welcome to Apex OS',
        bodyHtml: body,
        buttonText: 'Set up your password',
        buttonUrl: escapeHtml(url),
      });
      return sent ? 'SENT' : 'FAILED';
    } catch (error: any) {
      // Never log the error object: it could echo the link.
      this.logger.warn('Welcome invitation email failed.');
      return 'FAILED';
    }
  }

  private audit(actorId: string, userId: string, action: string, metadata: Record<string, unknown>) {
    this.eventLogger.log({ actorId, entityType: 'User', entityId: userId, action, metadata }).catch(() => {});
  }
}
