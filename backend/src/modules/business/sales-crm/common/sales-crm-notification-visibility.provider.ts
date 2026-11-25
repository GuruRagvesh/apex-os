import { Inject, Injectable, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesAccessService } from '../../../../common/services/sales-access.service';
import { NOTIFICATION_VISIBILITY_FILTERS, NotificationVisibilityFilter, NotificationVisibilityRow } from '../../../operations/notifications/notification-visibility.port';
import { SalesCrmAuthorizationService } from '../access/sales-crm-authorization.service';

const SALES_CRM_ENTITY_TYPE = 'sales_crm';
const MAX_ID_LENGTH = 100;

/**
 * WP-20 S3 (D4): a Sales CRM bell row is shown only while the person still has workspace access and the record it is
 * about is still in their scope. Everything is decided at read time from the evaluated entitlement; no role name is read.
 *
 * Cost per call: one entitlement snapshot, one query for the CRM rows' entity links, then at most one scoped lookup per
 * entity type (follow-ups resolve to their lead first, and every lead id is checked in one query). Never a query per row.
 *
 * Fail closed: no workspace access, an unknown entity type, a missing link or record, a malformed id, or any error hides
 * the CRM row. Errors are swallowed without logging record data. Non-CRM rows are never touched.
 */
@Injectable()
export class SalesCrmNotificationVisibilityProvider implements NotificationVisibilityFilter, OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authorization: SalesCrmAuthorizationService,
    private readonly access: SalesAccessService,
    @Optional() @Inject(NOTIFICATION_VISIBILITY_FILTERS) private readonly registry?: NotificationVisibilityFilter[],
  ) {}

  onModuleInit() {
    if (this.registry && !this.registry.includes(this)) this.registry.push(this);
  }

  async filter(userId: string, rows: NotificationVisibilityRow[]): Promise<Set<string>> {
    const crm = rows.filter((row) => row.entityType === SALES_CRM_ENTITY_TYPE);
    if (crm.length === 0) return new Set();
    const hideAll = () => new Set(crm.map((row) => row.id));
    try {
      const entitlement = await this.authorization.snapshot(userId);
      if (!entitlement?.hasWorkspaceAccess || entitlement.userId !== userId) return hideAll();

      const keys = [...new Set(crm.map((row) => row.dedupeKey).filter((key): key is string => typeof key === 'string' && key.length > 0 && key.length <= MAX_ID_LENGTH))];
      const links: any[] = keys.length
        ? await (this.prisma as any).salesCrmNotification.findMany({
          where: { targetUserId: userId, sourceEventId: { in: keys } },
          select: { sourceEventId: true, entityType: true, entityId: true, leadId: true, requirementId: true, followupId: true },
        })
        : [];
      const linkOf = new Map<string, any>(links.map((link) => [link.sourceEventId, link]));

      const ids = { lead: new Set<string>(), requirement: new Set<string>(), followup: new Set<string>(), client: new Set<string>(), trainer: new Set<string>() };
      const target = new Map<string, { type: keyof typeof ids | 'system'; id: string | null }>();
      for (const row of crm) {
        const link = row.dedupeKey ? linkOf.get(row.dedupeKey) : undefined;
        const resolved = link ? this.resolveTarget(link) : null;
        if (!resolved) continue; // no link, unknown type or malformed id: stays hidden
        target.set(row.id, resolved);
        if (resolved.type !== 'system' && resolved.id) ids[resolved.type].add(resolved.id);
      }

      const user = { id: userId, salesCrmEntitlement: entitlement };
      const actions: readonly string[] = entitlement.actions ?? [];
      const prisma = this.prisma as any;

      // Follow-ups are visible through their lead: resolve them first so every lead is checked in one query.
      const followupLead = new Map<string, string>();
      if (ids.followup.size) {
        const followups: any[] = await prisma.followUp.findMany({ where: { id: { in: [...ids.followup] } }, select: { id: true, leadId: true } });
        for (const followup of followups) if (followup.leadId) followupLead.set(followup.id, followup.leadId);
      }
      const leadIds = new Set<string>([...ids.lead, ...followupLead.values()]);
      const visibleLeads = new Set<string>();
      if (leadIds.size) {
        const where = await this.access.buildLeadWhereForUser({}, user);
        const found: any[] = await prisma.lead.findMany({ where: { AND: [{ id: { in: [...leadIds] } }, where] }, select: { id: true } });
        found.forEach((lead) => visibleLeads.add(lead.id));
      }
      const visibleRequirements = new Set<string>();
      if (ids.requirement.size) {
        const where = await this.access.buildRequirementWhere(user);
        const found: any[] = await prisma.requirement.findMany({ where: { AND: [{ id: { in: [...ids.requirement] } }, where] }, select: { id: true } });
        found.forEach((requirement) => visibleRequirements.add(requirement.id));
      }
      // Clients and trainers are read company-wide with their view action (approved doc 05), so the action plus an unarchived record decides.
      const visibleClients = new Set<string>();
      if (ids.client.size && actions.includes('clients.view')) {
        const found: any[] = await prisma.salesCrmClient.findMany({ where: { id: { in: [...ids.client] }, archivedAt: null }, select: { id: true } });
        found.forEach((client) => visibleClients.add(client.id));
      }
      const visibleTrainers = new Set<string>();
      if (ids.trainer.size && actions.includes('trainers.view')) {
        const found: any[] = await prisma.salesCrmTrainer.findMany({ where: { id: { in: [...ids.trainer] }, archivedAt: null }, select: { id: true } });
        found.forEach((trainer) => visibleTrainers.add(trainer.id));
      }

      const hidden = new Set<string>();
      for (const row of crm) {
        const resolved = target.get(row.id);
        let visible = false;
        if (resolved?.type === 'system') visible = true; // workspace access was checked above; the row needs no record scope
        else if (resolved?.id) {
          if (resolved.type === 'lead') visible = visibleLeads.has(resolved.id);
          else if (resolved.type === 'followup') visible = visibleLeads.has(followupLead.get(resolved.id) ?? '');
          else if (resolved.type === 'requirement') visible = visibleRequirements.has(resolved.id);
          else if (resolved.type === 'client') visible = visibleClients.has(resolved.id);
          else if (resolved.type === 'trainer') visible = visibleTrainers.has(resolved.id);
        }
        if (!visible) hidden.add(row.id);
      }
      return hidden;
    } catch {
      return hideAll();
    }
  }

  /** The record a stored CRM row is about, or null when it is not one this provider can check (so it stays hidden). */
  private resolveTarget(link: any): { type: 'lead' | 'requirement' | 'followup' | 'client' | 'trainer' | 'system'; id: string | null } | null {
    const valid = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH;
    switch (link.entityType) {
      case 'system': return { type: 'system', id: null };
      case 'lead': { const id = link.leadId ?? link.entityId; return valid(id) ? { type: 'lead', id } : null; }
      case 'requirement': { const id = link.requirementId ?? link.entityId; return valid(id) ? { type: 'requirement', id } : null; }
      case 'followup': { const id = link.followupId ?? link.entityId; return valid(id) ? { type: 'followup', id } : null; }
      case 'client': return valid(link.entityId) ? { type: 'client', id: link.entityId } : null;
      case 'trainer': return valid(link.entityId) ? { type: 'trainer', id: link.entityId } : null;
      default: return null;
    }
  }
}
