import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesAccessService } from '../../../../common/services/sales-access.service';
import { RequirementAccessPolicy } from '../requirements/requirement-access.policy';

/** Collections whose Database rows carry a "Linked Data" column. */
export const LINKED_DATA_COLLECTIONS = ['clients', 'trainers', 'vendors'] as const;
export type LinkedDataCollection = (typeof LINKED_DATA_COLLECTIONS)[number];

export function isLinkedDataCollection(value: string): value is LinkedDataCollection {
  return (LINKED_DATA_COLLECTIONS as readonly string[]).includes(value);
}

/** What this caller may be told about linked records. A count that is not permitted is `null`, never 0. */
export interface LinkedDataVisibility {
  leads: boolean;
  deals: boolean;
  requirements: boolean;
  clients: boolean;
  /** Deal amounts: the `deals.amount.view` action together with `deals.work`. Nothing is sent, not even a mask, without it. */
  dealValue: boolean;
}

export interface LinkedDataSummary {
  id: string;
  linkedLeadsCount: number | null;
  linkedDealsCount: number | null;
  linkedRequirementsCount: number | null;
  /** Trainers only: the active clients that have empanelled the trainer. */
  linkedClientsCount: number | null;
  latestLinkedActivityAt: string | null;
  permittedDealValue: number | null;
}

export interface LinkedDataResponse {
  collection: LinkedDataCollection;
  /** False when the CRM holds no relation at all between this collection and other records (vendors): every row is "no linked records". */
  supported: boolean;
  permitted: LinkedDataVisibility;
  /** Only records that have at least one permitted linked record; every other record has none. */
  items: LinkedDataSummary[];
}

const later = (a: Date | null | undefined, b: Date | null | undefined): Date | null => (a && b ? (a > b ? a : b) : a ?? b ?? null);

/**
 * The "Linked Data" column of the Master Database, derived only from canonical foreign keys and only over what the caller
 * may reach (D-scope: the same lead, requirement and deal visibility the Leads, Requirements and Deals pages use).
 *
 * - client ← leads: `Lead.companyId`. client ← requirements: `Requirement.clientId`. client ← deals: through the deal's lead
 *   (a deal has no client of its own). A company NAME is never used to link anything.
 * - trainer ← requirements: `SalesCrmRequirementTrainer`. trainer ← clients: `SalesCrmClientTrainer` (active clients).
 * - vendor: no relation exists, so nothing is linked.
 *
 * A fixed number of grouped queries per call (no per-row queries). Archived leads are excluded by the lead scope itself.
 */
@Injectable()
export class DatabaseLinkedDataService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalesAccessService,
    private readonly requirements: RequirementAccessPolicy,
  ) {}

  visibilityFor(user: any): LinkedDataVisibility {
    const actions: string[] = user?.salesCrmEntitlement?.actions ?? [];
    const deals = actions.includes('deals.work');
    return {
      leads: actions.includes('leads.view'),
      deals,
      requirements: true, // requirement visibility is the requirement scope itself, exactly as on the Clients page
      clients: actions.includes('clients.view'),
      dealValue: deals && actions.includes('deals.amount.view'),
    };
  }

  async summary(collection: string, user: any): Promise<LinkedDataResponse> {
    if (!isLinkedDataCollection(collection)) throw new BadRequestException('This collection has no linked-data summary');
    const permitted = this.visibilityFor(user);
    if (collection === 'vendors') return { collection, supported: false, permitted, items: [] };
    const items = collection === 'clients' ? await this.forClients(user, permitted) : await this.forTrainers(user, permitted);
    return { collection, supported: true, permitted, items };
  }

  private blank(id: string, permitted: LinkedDataVisibility): LinkedDataSummary {
    return {
      id,
      linkedLeadsCount: permitted.leads ? 0 : null,
      linkedDealsCount: permitted.deals ? 0 : null,
      linkedRequirementsCount: permitted.requirements ? 0 : null,
      linkedClientsCount: null,
      latestLinkedActivityAt: null,
      permittedDealValue: permitted.dealValue ? 0 : null,
    };
  }

  private async forClients(user: any, permitted: LinkedDataVisibility): Promise<LinkedDataSummary[]> {
    const leadScope = await this.access.buildLeadWhereForUser({}, user);
    const linkedLeads = { AND: [leadScope, { companyId: { not: null } }] };
    const requirementScope = await this.requirements.viewWhere(user);
    const byId = new Map<string, { s: LinkedDataSummary; latest: Date | null }>();
    const slot = (id: string) => {
      let entry = byId.get(id);
      if (!entry) { entry = { s: this.blank(id, permitted), latest: null }; byId.set(id, entry); }
      return entry;
    };

    // Leads and requirements: one grouped query each. Deals: one grouped query by lead, then one lookup of those leads' clients.
    const [leadGroups, requirementGroups, dealGroups] = await Promise.all([
      permitted.leads || permitted.deals ? this.prisma.lead.groupBy({ by: ['companyId'], where: linkedLeads, _count: { _all: true }, _max: { lastActivityDate: true, updatedAt: true } }) : Promise.resolve([]),
      this.prisma.requirement.groupBy({ by: ['clientId'], where: { AND: [{ clientId: { not: null } }, requirementScope] }, _count: { _all: true }, _max: { updatedAt: true } }),
      permitted.deals ? this.prisma.deal.groupBy({ by: ['leadId'], where: { lead: linkedLeads }, _count: { _all: true }, _sum: { valueNext: true }, _max: { updatedAt: true } }) : Promise.resolve([]),
    ]);

    if (permitted.leads) {
      for (const group of leadGroups) {
        if (!group.companyId) continue;
        const entry = slot(group.companyId);
        entry.s.linkedLeadsCount = group._count._all;
        entry.latest = later(entry.latest, later(group._max.lastActivityDate, group._max.updatedAt));
      }
    }
    for (const group of requirementGroups) {
      if (!group.clientId) continue;
      const entry = slot(group.clientId);
      entry.s.linkedRequirementsCount = group._count._all;
      entry.latest = later(entry.latest, group._max.updatedAt);
    }
    if (permitted.deals && dealGroups.length) {
      const owners = await this.prisma.lead.findMany({ where: { id: { in: dealGroups.map((group) => group.leadId) } }, select: { id: true, companyId: true } });
      const clientOfLead = new Map(owners.map((lead) => [lead.id, lead.companyId]));
      for (const group of dealGroups) {
        const clientId = clientOfLead.get(group.leadId);
        if (!clientId) continue;
        const entry = slot(clientId);
        entry.s.linkedDealsCount = (entry.s.linkedDealsCount ?? 0) + group._count._all;
        if (permitted.dealValue) entry.s.permittedDealValue = (entry.s.permittedDealValue ?? 0) + Number(group._sum.valueNext ?? 0);
        entry.latest = later(entry.latest, group._max.updatedAt);
      }
    }
    return this.finish(byId);
  }

  private async forTrainers(user: any, permitted: LinkedDataVisibility): Promise<LinkedDataSummary[]> {
    const requirementScope = await this.requirements.viewWhere(user);
    const byId = new Map<string, { s: LinkedDataSummary; latest: Date | null }>();
    const slot = (id: string) => {
      let entry = byId.get(id);
      if (!entry) { entry = { s: { ...this.blank(id, permitted), linkedLeadsCount: null, linkedDealsCount: null, permittedDealValue: null, linkedClientsCount: permitted.clients ? 0 : null }, latest: null }; byId.set(id, entry); }
      return entry;
    };
    const [mappings, empanelments] = await Promise.all([
      this.prisma.salesCrmRequirementTrainer.groupBy({ by: ['trainerId'], where: { requirement: requirementScope }, _count: { _all: true }, _max: { updatedAt: true } }),
      permitted.clients ? this.prisma.salesCrmClientTrainer.groupBy({ by: ['trainerId'], where: { client: { archivedAt: null } }, _count: { _all: true }, _max: { empanelledAt: true } }) : Promise.resolve([]),
    ]);
    for (const group of mappings) {
      const entry = slot(group.trainerId);
      entry.s.linkedRequirementsCount = group._count._all;
      entry.latest = later(entry.latest, group._max.updatedAt);
    }
    for (const group of empanelments) {
      const entry = slot(group.trainerId);
      entry.s.linkedClientsCount = group._count._all;
      entry.latest = later(entry.latest, group._max.empanelledAt);
    }
    return this.finish(byId);
  }

  private finish(byId: Map<string, { s: LinkedDataSummary; latest: Date | null }>): LinkedDataSummary[] {
    return [...byId.values()]
      .map(({ s, latest }) => ({ ...s, latestLinkedActivityAt: latest ? latest.toISOString() : null }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
}
