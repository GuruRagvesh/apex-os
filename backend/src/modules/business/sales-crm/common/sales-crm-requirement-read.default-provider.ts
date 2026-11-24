import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import {
  ClientRequirementsReader,
  RequirementPage,
  RequirementPageQuery,
  RequirementSummaryRow,
  TrainerRequirementRow,
  TrainerRequirementsReader,
} from './sales-crm-requirement-read.port';
import { crmDisplayName } from './sales-crm-person';

const SUMMARY_SELECT = {
  id: true,
  code: true,
  title: true,
  status: true,
  clientId: true,
  ownerId: true,
  createdAt: true,
  client: { select: { companyName: true } },
  owner: { select: { name: true, salesCrmMember: { select: { displayName: true } } } },
} as const;

/**
 * Interim requirement visibility until WP-12 supplies `RequirementAccessPolicy` (decision D13-5): Admin and
 * Super Admin see every requirement, everyone else only the requirements they own. This is the source's own rule
 * for client and trainer detail (non-super-admins saw `ownerId = actor`). WP-12 replaces this provider; it does
 * not extend it, and nothing else in Clients or Trainers decides requirement visibility.
 */
@Injectable()
export class SalesCrmRequirementReadDefaultProvider implements ClientRequirementsReader, TrainerRequirementsReader {
  constructor(private readonly prisma: PrismaService, private readonly accessPolicy: AccessPolicyService) {}

  /** No restriction for an administrator; otherwise only requirements the actor owns. */
  private visibility(actor: any): Record<string, unknown> {
    return this.accessPolicy.isAdmin(actor) ? {} : { ownerId: actor?.id ?? '__none__' };
  }

  private toRow(row: any): RequirementSummaryRow {
    return {
      id: row.id,
      code: row.code ?? null,
      title: row.title,
      status: row.status,
      clientId: row.clientId ?? null,
      clientName: row.client?.companyName ?? null,
      ownerId: row.ownerId ?? null,
      ownerName: crmDisplayName(row.owner),
      createdAt: row.createdAt,
    };
  }

  private searchWhere(search?: string): Record<string, unknown> {
    const term = search?.trim();
    if (!term) return {};
    return { OR: [{ title: { contains: term, mode: 'insensitive' } }, { code: { contains: term, mode: 'insensitive' } }, { status: { contains: term, mode: 'insensitive' } }] };
  }

  async listForClient(clientId: string, actor: any, query: RequirementPageQuery): Promise<RequirementPage<RequirementSummaryRow>> {
    const where = { clientId, ...this.visibility(actor), ...this.searchWhere(query.search) };
    const [rows, total] = await Promise.all([
      this.prisma.requirement.findMany({ where, select: SUMMARY_SELECT, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
      this.prisma.requirement.count({ where }),
    ]);
    return { items: rows.map((row: any) => this.toRow(row)), total, page: query.page, pageSize: query.pageSize };
  }

  async countsForClients(actor: any, clientIds: string[]): Promise<Record<string, number>> {
    const counts: Record<string, number> = Object.fromEntries(clientIds.map((id) => [id, 0]));
    if (clientIds.length === 0) return counts;
    const grouped = await this.prisma.requirement.groupBy({ by: ['clientId'], where: { clientId: { in: clientIds }, ...this.visibility(actor) }, _count: { _all: true } });
    for (const row of grouped) if (row.clientId) counts[row.clientId] = row._count._all;
    return counts;
  }

  async summary(actor: any): Promise<{ totalRequirements: number; repeatClients: number }> {
    const where = { clientId: { not: null }, client: { archivedAt: null }, ...this.visibility(actor) };
    const [totalRequirements, grouped] = await Promise.all([
      this.prisma.requirement.count({ where }),
      this.prisma.requirement.groupBy({ by: ['clientId'], where, _count: { _all: true }, having: { id: { _count: { gt: 1 } } } }),
    ]);
    return { totalRequirements, repeatClients: grouped.length };
  }

  async canView(requirementId: string, actor: any): Promise<boolean> {
    const found = await this.prisma.requirement.findFirst({ where: { id: requirementId, ...this.visibility(actor) }, select: { id: true } });
    return Boolean(found);
  }

  async listForTrainer(trainerId: string, actor: any, query: RequirementPageQuery): Promise<RequirementPage<TrainerRequirementRow>> {
    const where = { trainerId, requirement: { ...this.visibility(actor), ...this.searchWhere(query.search) } };
    const [rows, total] = await Promise.all([
      this.prisma.salesCrmRequirementTrainer.findMany({ where, select: { status: true, requirement: { select: SUMMARY_SELECT } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
      this.prisma.salesCrmRequirementTrainer.count({ where }),
    ]);
    return { items: rows.map((row: any) => ({ ...this.toRow(row.requirement), mappingStatus: String(row.status) })), total, page: query.page, pageSize: query.pageSize };
  }
}
