import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { NotificationType } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { COMPANY_CRON_TIMEZONE } from '../../../../common/constants/company-time.constants';
import { SalesCrmAuthorizationService } from './sales-crm-authorization.service';
import { describeAccessChange, fingerprintFunctions, fingerprintScope, lastCompanyDay } from './sales-crm-access-messages';
import { SalesCrmEntitlement } from './sales-crm-entitlement';

const EXPIRY_WARNING_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Tells people when their Sales CRM access changes for reasons nobody clicked
 * "save" on: a department transfer or department flag change, a scheduled
 * start, an expiry, a role change, rehire. It compares the live entitlement
 * with the last one recorded per person and notifies once per change.
 *
 * It never grants or removes anything. Request-time evaluation stays the only
 * authority, so a late or skipped run can delay a message but can never let
 * expired access through. Idempotent: the recorded state is the dedupe key,
 * and a person seen for the first time is recorded silently.
 */
@Injectable()
export class SalesCrmAccessReconcilerService {
  private readonly logger = new Logger(SalesCrmAccessReconcilerService.name);
  private running = false;

  constructor(private readonly prisma: PrismaService, private readonly authz: SalesCrmAuthorizationService) {}

  @Cron('*/10 * * * *', { name: 'sales-crm-access-reconcile', timeZone: COMPANY_CRON_TIMEZONE })
  async scheduled() {
    if (this.running) return;
    this.running = true;
    try {
      const result = await this.reconcileAll();
      if (result.notified) this.logger.log(`Sales CRM access reconcile: ${result.notified} notice(s) across ${result.checked} people`);
    } catch (error: any) {
      this.logger.error(`Sales CRM access reconcile failed: ${error?.message}`);
    } finally {
      this.running = false;
    }
  }

  async reconcileAll(userIds?: string[]) {
    const people = await this.prisma.user.findMany({
      where: { isSystemAccount: false, ...(userIds ? { id: { in: userIds } } : {}) },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    let notified = 0;
    for (const person of people) {
      try {
        if (await this.reconcileOne(person.id)) notified++;
      } catch (error: any) {
        this.logger.warn(`Sales CRM access reconcile skipped one person: ${error?.message}`);
      }
    }
    return { checked: people.length, notified };
  }

  /** Returns true when a notice was sent. */
  async reconcileOne(userId: string, now: Date = this.authz.now()): Promise<boolean> {
    const entitlement = await this.authz.snapshot(userId, now);
    const state = await this.prisma.salesCrmAccessState.findUnique({ where: { userId } });
    if (!state) {
      await this.authz.recordState(userId, entitlement);
      return false;
    }
    let sent = false;
    const change = describeAccessChange(
      { hasWorkspaceAccess: state.hasAccess, status: state.status, accessSource: state.accessSource, startsAt: state.scheduleNoticedFor?.toISOString() ?? null, functionsKey: state.functionsKey, scopeKey: state.scopeKey, functions: [] },
      { hasWorkspaceAccess: entitlement.hasWorkspaceAccess, status: entitlement.status, accessSource: entitlement.accessSource, startsAt: entitlement.startsAt, functionsKey: fingerprintFunctions(entitlement), scopeKey: fingerprintScope(entitlement), functions: entitlement.functions },
    );
    if (change) {
      await this.authz.sendAccessMessage(userId, change, entitlement);
      sent = true;
    }
    const extra: { expiryWarnedFor?: Date | null } = {};
    if (await this.maybeWarnExpiry(userId, entitlement, state.expiryWarnedFor, now)) {
      extra.expiryWarnedFor = new Date(entitlement.expiresAt!);
      sent = true;
    }
    const changed = change
      || state.hasAccess !== entitlement.hasWorkspaceAccess
      || state.status !== entitlement.status
      || state.accessSource !== entitlement.accessSource
      || state.functionsKey !== fingerprintFunctions(entitlement)
      || state.scopeKey !== fingerprintScope(entitlement)
      || extra.expiryWarnedFor;
    if (changed) await this.authz.recordState(userId, entitlement, extra);
    return sent;
  }

  private async maybeWarnExpiry(userId: string, e: SalesCrmEntitlement, warnedFor: Date | null, now: Date) {
    if (!e.hasWorkspaceAccess || !e.expiresAt) return false;
    const expires = new Date(e.expiresAt);
    if (expires.getTime() - now.getTime() > EXPIRY_WARNING_MS) return false;
    if (warnedFor && warnedFor.getTime() === expires.getTime()) return false;
    await this.authz.sendAccessMessage(userId, {
      kind: 'EXPIRED',
      title: 'Sales CRM access ending soon',
      message: `Your temporary Sales CRM access ends on ${lastCompanyDay(e.expiresAt)}. Ask your manager if you still need it.`,
      type: NotificationType.WARNING as any,
      email: false,
    }, e);
    return true;
  }
}
