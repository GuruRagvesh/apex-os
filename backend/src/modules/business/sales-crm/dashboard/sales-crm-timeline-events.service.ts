import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';

/** One saved CRM action: [minute of the company day, activity type, company, detail]. Requirement work is typed `REQ:<type>`. */
export type CrmTimelineEvent = [number, string, string, string];

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
// Left out on purpose (owner, 19 Dec 2026): not one of the 15 timeline operations.
const SKIPPED = new Set(['Ownership Transfer Requested']);

/**
 * The Sales CRM operations a person saved in one month, by company day, for the Productivity Timeline on the Sales CRM Dashboard
 * (owner, 21 Dec 2026): every lead activity (lead created / updated, stage change, activities, follow-ups, owner change, deals,
 * merges) and every requirement activity they authored. No access check: the controller checks the Sales CRM scope first.
 */
@Injectable()
export class SalesCrmTimelineEventsService {
  constructor(private readonly prisma: PrismaService, private readonly tva: TVAService) {}

  async forMonth(userId: string, month: string): Promise<Record<string, CrmTimelineEvent[]>> {
    if (!MONTH_RE.test(month ?? '')) throw new BadRequestException('month must be YYYY-MM');
    const [y, m] = month.split('-').map(Number);
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    const from = this.tva.companyInstantAt(`${month}-01`, '00:00') as Date;
    const to = this.tva.companyInstantAt(`${next}-01`, '00:00') as Date;
    const [leadRows, reqRows] = await Promise.all([
      this.prisma.leadActivity.findMany({
        where: { createdById: userId, occurredAt: { gte: from, lt: to } },
        select: { occurredAt: true, activityType: true, previousStage: true, newStage: true, comment: true, lead: { select: { company: true } } },
        orderBy: { occurredAt: 'asc' },
      }),
      this.prisma.salesCrmRequirementActivity.findMany({
        where: { createdById: userId, occurredAt: { gte: from, lt: to } },
        select: { occurredAt: true, activityType: true, comment: true, requirement: { select: { title: true, client: { select: { companyName: true } } } } },
        orderBy: { occurredAt: 'asc' },
      }),
    ]);
    const starts = new Map<string, number>();
    const place = (at: Date): [string, number] => {
      const date = this.tva.companyBusinessDate(at);
      let start = starts.get(date);
      if (start == null) { start = (this.tva.companyInstantAt(date, '00:00') as Date).getTime(); starts.set(date, start); }
      return [date, Math.round((at.getTime() - start) / 6000) / 10];
    };
    const days: Record<string, CrmTimelineEvent[]> = {};
    const push = (at: Date, type: string, company: string, detail: string) => {
      const [date, minute] = place(at);
      (days[date] ||= []).push([minute, type, company, detail]);
    };
    for (const a of leadRows) {
      if (SKIPPED.has(a.activityType)) continue;
      const detail = a.previousStage && a.newStage ? `${a.previousStage} → ${a.newStage}` : (a.comment ?? '').slice(0, 80);
      push(a.occurredAt, a.activityType, a.lead?.company?.trim() ?? '', detail);
    }
    for (const a of reqRows) {
      push(a.occurredAt, `REQ:${a.activityType}`, a.requirement?.client?.companyName?.trim() || a.requirement?.title?.trim() || '', (a.comment ?? '').slice(0, 80));
    }
    for (const list of Object.values(days)) list.sort((a, b) => a[0] - b[0]);
    return days;
  }
}
