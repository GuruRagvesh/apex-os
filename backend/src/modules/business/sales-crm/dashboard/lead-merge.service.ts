import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesCrmAuditService } from '../common/sales-crm-audit.service';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { recalculateNextFollowUpAt } from '../followups/followup-recalculate';
import { LeadAccessPolicy } from '../leads/lead-access.policy';
import { LeadsService } from '../leads.service';
import { DuplicateField, pocName } from './lead-reports-rules';
import { LeadReportsService } from './lead-reports.service';

/** Activity types the merge writes (system entries: never counted as engagement, see ANALYTICS_SYSTEM_ACTIVITY_TYPES). */
export const LEAD_MERGED_ACTIVITY = 'Lead Merged';
export const LEAD_MERGED_INTO_ACTIVITY = 'Merged Into Lead';

/** The fields compared in a merge preview. The surviving lead keeps its own value for every one of them. */
const COMPARED_FIELDS = [
  ['poc', 'POC Name'], ['company', 'Company'], ['email', 'Email'], ['phone', 'Phone Number'], ['alternatePhone', 'Alternate Phone'],
  ['designation', 'Designation'], ['location', 'Location'], ['leadSource', 'Lead Source'], ['companySize', 'Company Size'],
  ['leadStage', 'Lead Stage'], ['ownerId', 'Lead Owner'], ['score', 'Lead Score'],
] as const;

const UNSET = (value: unknown) => value === null || value === undefined || String(value).trim() === '';

/**
 * Merging a Duplicate Leads group (2026-12-08). There was no merge capability before this, so it is defined here:
 *
 *  - Admin / Super Admin only (the lead archive rule: a merge archives the leads it absorbs);
 *  - the group is recomputed on the server from its opaque id inside the caller's scope; the surviving lead and the leads to merge
 *    must all belong to it, and the person must choose the survivor explicitly (nothing merges because a group exists);
 *  - one transaction: the absorbed leads' activities, follow-ups, notes, requirements and deals move to the survivor; each absorbed
 *    lead is archived (never hard-deleted) and keeps an entry saying where it went; the survivor gets an entry listing what it
 *    absorbed; the audit log records the merge with the moved record counts. The survivor's own field values are kept unchanged;
 *    the preview lists every differing value so nothing is lost silently (the absorbed lead stays readable in Archived Leads);
 *  - refused when a lead has a pending ownership transfer, or changed while the merge ran.
 */
@Injectable()
export class LeadMergeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reports: LeadReportsService,
    private readonly policy: LeadAccessPolicy,
    private readonly audit: SalesCrmAuditService,
    private readonly events: SalesCrmEventsService,
    private readonly leads: LeadsService,
  ) {}

  private assertAdmin(user: any) {
    if (!this.policy.isAdmin(user)) throw new ForbiddenException('Only an Admin or Super Admin can merge or delete leads');
  }

  /** Validates the selection against the recomputed group. */
  private async selection(field: DuplicateField, groupId: string, survivorId: string, mergeIds: string[], user: any) {
    this.assertAdmin(user);
    const ctx = await this.reports.context({ field }, user);
    const { members } = await this.reports.findDuplicateGroup(ctx, field, groupId);
    const inGroup = new Set(members.map((lead) => lead.id));
    const others = [...new Set(mergeIds)];
    if (!inGroup.has(survivorId)) throw new BadRequestException('Choose the lead to keep from this group');
    if (!others.length || others.includes(survivorId)) throw new BadRequestException('Choose at least one other lead to merge into the lead you keep');
    if (others.some((id) => !inGroup.has(id))) throw new BadRequestException('Every lead to merge must belong to this group');
    return { survivorId, mergeIds: others };
  }

  private async load(ids: string[]) {
    return this.prisma.lead.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: {
        id: true, poc: true, company: true, email: true, phone: true, alternatePhone: true, designation: true, location: true, leadSource: true,
        companySize: true, leadStage: true, ownerId: true, score: true, updatedAt: true,
        _count: { select: { activities: true, followups: true, notes: true, requirements: true, deals: true } },
        transferRequests: { where: { status: 'PENDING' }, select: { id: true } },
      },
    });
  }

  async preview(body: { field: DuplicateField; key: string; survivorId: string; mergeIds: string[] }, user: any) {
    const { survivorId, mergeIds } = await this.selection(body.field, body.key, body.survivorId, body.mergeIds, user);
    const rows = await this.load([survivorId, ...mergeIds]);
    const survivor = rows.find((row) => row.id === survivorId);
    if (!survivor || rows.length !== mergeIds.length + 1) throw new ConflictException('A selected lead changed. Build the report again.');
    const absorbed = mergeIds.map((id) => rows.find((row) => row.id === id)!);
    const names = await this.reports.names(rows.map((row) => row.ownerId));
    const show = (key: string, value: unknown) => (key === 'ownerId' ? (value ? names.get(String(value)) ?? 'Former member' : 'Unassigned') : UNSET(value) ? '' : String(value));
    const conflicts = COMPARED_FIELDS.map(([key, label]) => {
      const kept = show(key, (survivor as any)[key]);
      const differing = absorbed.filter((lead) => show(key, (lead as any)[key]) !== kept && !UNSET((lead as any)[key]))
        .map((lead) => ({ leadId: lead.id, lead: pocName(lead.poc), value: show(key, (lead as any)[key]) }));
      return { field: label, kept, differing };
    }).filter((row) => row.differing.length);
    return {
      survivor: { leadId: survivor.id, lead: pocName(survivor.poc), company: survivor.company },
      merged: absorbed.map((lead) => ({ leadId: lead.id, lead: pocName(lead.poc), company: lead.company, moves: lead._count, pendingTransfer: lead.transferRequests.length > 0 })),
      conflicts,
      retained: absorbed.reduce((sum, lead) => ({
        activities: sum.activities + lead._count.activities, followups: sum.followups + lead._count.followups, notes: sum.notes + lead._count.notes,
        requirements: sum.requirements + lead._count.requirements, deals: sum.deals + lead._count.deals,
      }), { activities: 0, followups: 0, notes: 0, requirements: 0, deals: 0 }),
      blocked: rows.some((row) => row.transferRequests.length > 0) ? 'A selected lead has a pending ownership transfer. Resolve it first.' : null,
    };
  }

  async merge(body: { field: DuplicateField; key: string; survivorId: string; mergeIds: string[] }, user: any) {
    const { survivorId, mergeIds } = await this.selection(body.field, body.key, body.survivorId, body.mergeIds, user);
    const before = await this.load([survivorId, ...mergeIds]);
    if (before.length !== mergeIds.length + 1) throw new ConflictException('A selected lead changed. Build the report again.');
    if (before.some((row) => row.transferRequests.length > 0)) throw new ConflictException('A selected lead has a pending ownership transfer. Resolve it first.');
    const survivor = before.find((row) => row.id === survivorId)!;
    const absorbed = mergeIds.map((id) => before.find((row) => row.id === id)!);
    const now = new Date();
    const { moved, envelopes } = await this.prisma.$transaction(async (tx) => {
      // Optimistic check: nobody archived or edited a selected lead since it was read.
      const current = await tx.lead.findMany({ where: { id: { in: [survivorId, ...mergeIds] }, deletedAt: null }, select: { id: true, updatedAt: true } });
      const stale = before.some((row) => current.find((c) => c.id === row.id)?.updatedAt.getTime() !== row.updatedAt.getTime());
      if (current.length !== before.length || stale) throw new ConflictException('A selected lead changed. Build the report again.');
      const where = { leadId: { in: mergeIds } };
      const counts = {
        activities: (await tx.leadActivity.updateMany({ where, data: { leadId: survivorId } })).count,
        followups: (await tx.followUp.updateMany({ where, data: { leadId: survivorId } })).count,
        notes: (await tx.salesCrmLeadNote.updateMany({ where, data: { leadId: survivorId } })).count,
        requirements: (await tx.requirement.updateMany({ where, data: { leadId: survivorId } })).count,
        deals: (await tx.deal.updateMany({ where, data: { leadId: survivorId } })).count,
      };
      const archived = await tx.lead.updateMany({ where: { id: { in: mergeIds }, deletedAt: null }, data: { deletedAt: now, nextFollowUpAt: null } });
      if (archived.count !== mergeIds.length) throw new ConflictException('A selected lead changed. Build the report again.');
      for (const lead of absorbed) {
        await tx.leadActivity.create({ data: { leadId: lead.id, activityType: LEAD_MERGED_INTO_ACTIVITY, comment: `Merged into ${pocName(survivor.poc)} (${survivor.company})`, message: `Merged into lead ${survivorId}`, stage: lead.leadStage, createdById: user.id, occurredAt: now, stageDetails: { mergedInto: survivorId, field: body.field } as any } });
      }
      await tx.leadActivity.create({
        data: {
          leadId: survivorId, activityType: LEAD_MERGED_ACTIVITY, stage: survivor.leadStage, createdById: user.id, occurredAt: now,
          comment: `Merged ${absorbed.length} duplicate lead${absorbed.length === 1 ? '' : 's'}: ${absorbed.map((lead) => `${pocName(lead.poc)} (${lead.company})`).join('; ')}`.slice(0, 2000),
          stageDetails: { merged: mergeIds, field: body.field, moved: counts } as any,
        },
      });
      await recalculateNextFollowUpAt(tx, survivorId);
      await tx.salesCrmDuplicateCandidate.updateMany({ where: { entityType: 'LEAD', status: 'OPEN', recordIds: { hasSome: mergeIds } }, data: { status: 'MERGED', reviewedById: user.id, reviewedAt: now, note: `Merged into ${survivorId}` } });
      await this.audit.record({ actorId: user.id, action: 'crm.lead.merged', entityType: 'sales_crm.lead', entityId: survivorId, metadata: { survivorId, mergedIds: mergeIds, field: body.field, moved: counts } }, tx);
      const out = [];
      for (const id of mergeIds) out.push(...(await this.events.record(tx, { eventType: 'lead.archived', aggregateId: id, actorId: user.id, leadId: id })));
      return { moved: counts, envelopes: out };
    });
    this.events.deliverAfterCommit(envelopes);
    return { survivorId, mergedIds: mergeIds, moved };
  }

  /**
   * Delete from a duplicate group: the CRM's existing lead delete (archive, Admin / Super Admin only, children kept), one lead at a
   * time, for leads that belong to the recomputed group. Never automatic.
   */
  async remove(body: { field: DuplicateField; key: string; leadIds: string[] }, user: any) {
    this.assertAdmin(user);
    const ctx = await this.reports.context({ field: body.field }, user);
    const { members } = await this.reports.findDuplicateGroup(ctx, body.field, body.key);
    const inGroup = new Set(members.map((lead) => lead.id));
    const ids = [...new Set(body.leadIds)];
    if (ids.some((id) => !inGroup.has(id))) throw new BadRequestException('Every lead to delete must belong to this group');
    const deleted: string[] = [];
    for (const id of ids) {
      await this.leads.remove(id, user);
      deleted.push(id);
    }
    return { deleted };
  }
}
