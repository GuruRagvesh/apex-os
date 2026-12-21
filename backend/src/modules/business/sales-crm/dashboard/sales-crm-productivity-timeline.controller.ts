import { Controller, ForbiddenException, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { PrismaService } from '../../../../prisma/prisma.service';
import { ProductivityTimelineV2Service } from '../../../platform/workday/productivity-timeline-v2.service';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { AnalyticsService } from '../analytics/analytics.service';
import { SalesCrmTimelineEventsService } from './sales-crm-timeline-events.service';

/**
 * The Productivity Timeline on the Sales CRM Dashboard (owner, 21 Dec 2026). The same timeline as the Apex Home page, but the
 * people come from the Sales CRM record scope, not the Apex hierarchy: OWN sees only themself, TEAM and DEPARTMENT the CRM
 * members they cover, COMPANY every active CRM member. Both calls check that scope again on every request.
 */
@ApiTags('Sales CRM — Productivity Timeline')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@RequireSalesCrmAction('crm.workspace.open')
@Controller('sales-crm/productivity-timeline')
export class SalesCrmProductivityTimelineController {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly timeline: ProductivityTimelineV2Service,
    private readonly prisma: PrismaService,
    private readonly events: SalesCrmTimelineEventsService,
  ) {}

  @Get('people')
  async people(@CurrentUser() user: any) {
    const ids = await this.scopeIds(user);
    if (!ids.length) return [];
    return this.prisma.user.findMany({
      where: { id: { in: ids }, isActive: true, isSystemAccount: false },
      select: { id: true, name: true, photoUrl: true, avatar: true, role: { select: { name: true } }, department: { select: { id: true, name: true } } },
      orderBy: [{ department: { name: 'asc' } }, { name: 'asc' }],
    });
  }

  @Get('v2')
  async data(@CurrentUser() user: any, @Query('userId') userId: string, @Query('month') month: string) {
    const ids = await this.scopeIds(user);
    if (!userId || !ids.includes(userId)) throw new ForbiddenException('This person is outside your Sales CRM scope');
    // The Apex timeline (sessions, breaks, meetings, KPIs) plus the CRM actions saved in the month (21 Dec 2026).
    const [base, crm] = await Promise.all([this.timeline.build(userId, month), this.events.forMonth(userId, month)]);
    return { ...base, crm };
  }

  /** The caller plus every active CRM member inside their Sales CRM scope. */
  private async scopeIds(user: any): Promise<string[]> {
    const scope = await this.analytics.scopePeople(user);
    return [...new Set([user.id, ...scope.people.map((person) => person.id)])];
  }
}
