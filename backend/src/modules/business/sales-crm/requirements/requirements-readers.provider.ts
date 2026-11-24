import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import {
  ClientRequirementsReader, RequirementPage, RequirementPageQuery, RequirementSummaryRow, TrainerRequirementRow, TrainerRequirementsReader,
} from '../common/sales-crm-requirement-read.port';
import { RequirementAccessPolicy } from './requirement-access.policy';
import { crmDisplayName } from '../common/sales-crm-person';

const SUMMARY_SELECT = {
  id: true, code: true, title: true, status: true, clientId: true, ownerId: true, createdAt: true,
  client: { select: { companyName: true } },
  owner: { select: { name: true, salesCrmMember: { select: { displayName: true } } } },
} as const;

/**
 * Answers the two WP-13 read ports with WP-12's own visibility rule (`RequirementAccessPolicy.viewWhere`), replacing
 * the interim owner-only provider. Clients and Trainers keep asking the same tokens; only this answer changes.
 */
@Injectable()
export class RequirementsReadersProvider implements ClientRequirementsReader, TrainerRequirementsReader {
  constructor(private readonly prisma: PrismaService, private readonly policy: RequirementAccessPolicy) {}

  private toRow(row: any): RequirementSummaryRow {
    return {
      id: row.id, code: row.code ?? null, title: row.title, status: row.status, clientId: row.clientId ?? null, clientName: row.client?.companyName ?? null,
      ownerId: row.ownerId ?? null, ownerName: crmDisplayName(row.owner), createdAt: row.createdAt,
    };
  }

  private searchWhere(search?: string): Record<string, unknown> {
    const term = search?.trim();
    if (!term) return {};
    return { OR: [{ title: { contains: term, mode: 'insensitive' } }, { code: { contains: term, mode: 'insensitive' } }, { status: { contains: term, mode: 'insensitive' } }] };
  }

  async listForClient(clientId: string, actor: any, query: RequirementPageQuery): Promise<RequirementPage<RequirementSummaryRow>> {
    const scope = await this.policy.viewWhere(actor);
    const where = { AND: [{ clientId }, scope, this.searchWhere(query.search)] };
    const [rows, total] = await Promise.all([
      this.prisma.requirement.findMany({ where, select: SUMMARY_SELECT, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
      this.prisma.requirement.count({ where }),
    ]);
    return { items: rows.map((row) => this.toRow(row)), total, page: query.page, pageSize: query.pageSize };
  }

  async countsForClients(actor: any, clientIds: string[]): Promise<Record<string, number>> {
    const counts: Record<string, number> = Object.fromEntries(clientIds.map((id) => [id, 0]));
    if (clientIds.length === 0) return counts;
    const scope = await this.policy.viewWhere(actor);
    const grouped = await this.prisma.requirement.groupBy({ by: ['clientId'], where: { AND: [{ clientId: { in: clientIds } }, scope] }, _count: { _all: true } });
    for (const row of grouped) if (row.clientId) counts[row.clientId] = row._count._all;
    return counts;
  }

  async summary(actor: any): Promise<{ totalRequirements: number; repeatClients: number }> {
    const scope = await this.policy.viewWhere(actor);
    const where = { AND: [{ clientId: { not: null } }, { client: { archivedAt: null } }, scope] };
    const [totalRequirements, grouped] = await Promise.all([
      this.prisma.requirement.count({ where }),
      this.prisma.requirement.groupBy({ by: ['clientId'], where, _count: { _all: true }, having: { id: { _count: { gt: 1 } } } }),
    ]);
    return { totalRequirements, repeatClients: grouped.length };
  }

  async listForTrainer(trainerId: string, actor: any, query: RequirementPageQuery): Promise<RequirementPage<TrainerRequirementRow>> {
    const scope = await this.policy.viewWhere(actor);
    const where = { trainerId, requirement: { AND: [scope, this.searchWhere(query.search)] } };
    const [rows, total] = await Promise.all([
      this.prisma.salesCrmRequirementTrainer.findMany({ where, select: { status: true, requirement: { select: SUMMARY_SELECT } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
      this.prisma.salesCrmRequirementTrainer.count({ where }),
    ]);
    return { items: rows.map((row: any) => ({ ...this.toRow(row.requirement), mappingStatus: String(row.status) })), total, page: query.page, pageSize: query.pageSize };
  }

  async canView(requirementId: string, actor: any): Promise<boolean> {
    const scope = await this.policy.viewWhere(actor);
    return Boolean(await this.prisma.requirement.findFirst({ where: { AND: [{ id: requirementId }, scope] }, select: { id: true } }));
  }
}
