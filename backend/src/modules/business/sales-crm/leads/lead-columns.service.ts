import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesCrmAuditService } from '../common/sales-crm-audit.service';
import { UpdateColumnsDto } from './dto/update-columns.dto';

/** Per-user lead list columns (ported from the standalone CRM's getColumns / updateColumns). Always the caller's own row. */
@Injectable()
export class LeadColumnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: SalesCrmAuditService,
  ) {}

  async get(user: any) {
    const preference = await this.prisma.salesCrmLeadColumnPreference.findUnique({ where: { userId: user.id } });
    return { columns: (preference?.columns as unknown[] | null) ?? [] };
  }

  async update(dto: UpdateColumnsDto, user: any) {
    const columns = dto.columns as Prisma.InputJsonValue;
    const preference = await this.prisma.salesCrmLeadColumnPreference.upsert({
      where: { userId: user.id },
      update: { columns },
      create: { userId: user.id, columns },
    });
    await this.audit.record({ actorId: user.id, action: 'crm.lead.columns_updated', entityType: 'sales_crm.lead_column_preference', entityId: preference.id });
    return { columns: preference.columns };
  }
}
