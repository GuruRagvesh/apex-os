import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesAccessService } from '../../../../common/services/sales-access.service';
import { SalesCrmAuthorizationService } from '../../../business/sales-crm/access/sales-crm-authorization.service';
import { canSeePayments, canViewDealMoney } from '../../../business/sales-crm/deals/deal-view';

const DEAL_SELECT = {
  id: true, stage: true, wonAt: true, value: true, valueNext: true, paymentStatus: true, leadId: true,
  lead: { select: { ownerId: true, company: true, companyId: true } },
  requirement: { select: { clientId: true } },
} as const;
const WON = 'Won';
const OPTIONS = 30;

export interface ProjectLinks { clientId: string | null; dealId: string | null }

/**
 * The client and the won deal behind a project. Sales CRM rules decide who sees
 * a deal: workspace access, and the deal's lead inside the person's own record
 * scope. Value and payment also need deal access (canSeePayments).
 */
@Injectable()
export class ProjectLinksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sales: SalesAccessService,
    private readonly authz: SalesCrmAuthorizationService,
  ) {}

  /** The caller with the sales entitlement the CRM guard would attach, read from the database now. */
  private async salesUser(user: any) {
    return { ...user, salesCrmEntitlement: await this.authz.snapshot(user.id) };
  }

  private async findDeal(dealId: string, salesUser: any) {
    if (!salesUser.salesCrmEntitlement.hasWorkspaceAccess) return null;
    return this.prisma.deal.findFirst({ where: { id: dealId, lead: await this.sales.buildLeadWhereForUser({}, salesUser) }, select: DEAL_SELECT });
  }

  /** May choose clients and deals at all (the project's own edit right is checked separately). */
  async hasSalesAccess(user: any): Promise<boolean> {
    const e = await this.authz.snapshot(user.id);
    return e.hasWorkspaceAccess && e.actions.includes('clients.view');
  }

  /** What this person may see of the links: the client's name for everyone on the project, the deal for sales and admins. */
  async describe(links: ProjectLinks, user: any) {
    const [client, seller] = await Promise.all([
      links.clientId ? this.prisma.salesCrmClient.findUnique({ where: { id: links.clientId }, select: { id: true, companyName: true, archivedAt: true } }) : null,
      this.salesUser(user),
    ]);
    const deal = links.dealId ? await this.findDeal(links.dealId, seller) : null;
    const seesPayments = canSeePayments(seller);
    // The id opens the client in Sales CRM, so only a person who can open it gets it.
    const opensClient = seller.salesCrmEntitlement.actions.includes('clients.view') && !client?.archivedAt;
    return {
      client: client && { id: opensClient ? client.id : null, name: client.companyName },
      deal: deal && {
        id: deal.id, stage: deal.stage, wonAt: deal.wonAt, leadId: deal.leadId,
        // Left out, not null: null means nobody recorded one.
        ...(seesPayments ? { paymentStatus: deal.paymentStatus } : {}),
        value: seesPayments && canViewDealMoney(deal.lead, seller) ? Number(deal.valueNext) : null,
      },
    };
  }

  /** Checks a choice of client and deal and answers what to store. A deal brings its own client. */
  async resolve(input: { clientId?: unknown; dealId?: unknown }, current: ProjectLinks, user: any): Promise<ProjectLinks> {
    const clientId = this.idOrNull(input.clientId, 'client');
    const dealId = this.idOrNull(input.dealId, 'deal');
    const seller = await this.assertSales(user);
    if (current.dealId && current.dealId !== dealId && !(await this.findDeal(current.dealId, seller))) {
      throw new ForbiddenException('This project is linked to a deal you cannot see. Ask an admin to change it.');
    }
    let dealClient: string | null = null;
    if (dealId) {
      const deal = await this.findDeal(dealId, seller);
      if (!deal) throw new NotFoundException('Deal not found');
      if (deal.stage !== WON && dealId !== current.dealId) throw new BadRequestException('Only a won deal can be linked to a project.');
      dealClient = deal.requirement?.clientId ?? deal.lead.companyId;
    }
    if (dealClient && clientId && clientId !== dealClient) throw new BadRequestException('This deal belongs to another client.');
    const chosen = dealClient ?? clientId;
    if (chosen && chosen !== current.clientId && !(await this.prisma.salesCrmClient.count({ where: { id: chosen, archivedAt: null } }))) {
      throw new NotFoundException('Client not found');
    }
    return { clientId: chosen, dealId };
  }

  async options(rawSearch: unknown, user: any) {
    const seller = await this.assertSales(user);
    const search = typeof rawSearch === 'string' ? rawSearch.trim() : '';
    const like = { contains: search, mode: 'insensitive' as const };
    const [clients, deals] = await Promise.all([
      this.prisma.salesCrmClient.findMany({ where: { archivedAt: null, companyName: like }, orderBy: { companyName: 'asc' }, take: OPTIONS, select: { id: true, companyName: true } }),
      this.prisma.deal.findMany({
        where: { stage: WON, lead: { AND: [await this.sales.buildLeadWhereForUser({}, seller), { company: like }] } },
        orderBy: [{ wonAt: 'desc' }, { id: 'asc' }], take: OPTIONS,
        select: { id: true, wonAt: true, lead: { select: { company: true } }, requirement: { select: { title: true } } },
      }),
    ]);
    return {
      clients: clients.map((c) => ({ id: c.id, name: c.companyName })),
      deals: deals.map((d) => ({ id: d.id, company: d.lead.company, requirement: d.requirement?.title ?? null, wonAt: d.wonAt })),
    };
  }

  /** What sales did, by type and stage only: the words of a call or note stay in Sales CRM. */
  async salesActivity(dealId: string | null, user: any, before: Date | undefined, take: number) {
    const deal = dealId ? await this.findDeal(dealId, await this.salesUser(user)) : null;
    if (!deal) return [];
    const rows = await this.prisma.leadActivity.findMany({
      where: { leadId: deal.leadId, ...(before ? { occurredAt: { lt: before } } : {}) }, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], take,
      select: { id: true, activityType: true, newStage: true, occurredAt: true, createdBy: { select: { name: true } } },
    });
    const items = rows.map((r) => ({ id: `sales:${r.id}`, at: r.occurredAt, actor: r.createdBy?.name ?? null, text: r.newStage ? `${r.activityType}: ${r.newStage}` : r.activityType }));
    if (deal.wonAt && (!before || deal.wonAt < before)) items.push({ id: `won:${deal.id}`, at: deal.wonAt, actor: null, text: 'Deal won' });
    return items;
  }

  private async assertSales(user: any) {
    const seller = await this.salesUser(user);
    const { hasWorkspaceAccess, actions } = seller.salesCrmEntitlement;
    if (!hasWorkspaceAccess || !actions.includes('clients.view')) throw new ForbiddenException('Only people with Sales CRM access can link a client or a deal.');
    return seller;
  }

  private idOrNull(value: unknown, what: string): string | null {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string') throw new BadRequestException(`Choose a ${what}.`);
    return value;
  }
}
