import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { HrAccessService } from '../hr-access.service';
import { HrScopeService, type HrScope } from '../hr-scope.service';
import { addMonths, computePeopleTab, monthOf, peopleCsv, type ExitInput, type PersonInput } from './hr-people.compute';
import type { PeopleCsvQueryDto, PeopleQueryDto } from './hr-people.dto';
import type { PeopleTabData } from './hr-people.types';

/** Longest range the page may ask for (ten years of months). */
const MAX_MONTHS = 120;

const PERSON_SELECT = {
  id: true,
  name: true,
  isActive: true,
  employmentType: true,
  gender: true,
  dateOfBirth: true,
  joiningDate: true,
  lastWorkingDate: true,
  probationEndsOn: true,
  contractEndsOn: true,
  employmentState: true,
  scheduledActivationOn: true,
  role: { select: { name: true } },
  department: { select: { id: true, name: true } },
  employmentPeriods: { select: { startDate: true, endDate: true, probationStatus: true } },
} as const;

/**
 * HR Management -> People. One read for the whole tab, through the HR scope
 * (PR 1): the switch must be on (404 otherwise), employees and interns get
 * 403, managers and team leads see their team, HR and admins the company.
 * Every filter is applied here, on the server. Reads only.
 */
@Injectable()
export class HrPeopleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly access: HrAccessService,
    private readonly scopes: HrScopeService,
  ) {}

  async people(viewer: any, query: PeopleQueryDto = {}): Promise<PeopleTabData> {
    const scope = await this.access.assertTab(viewer, 'people');
    return this.compute(scope, query);
  }

  /** The People list as CSV. HR and admins only (owner rule): team leaders get 403. */
  async csv(viewer: any, query: PeopleCsvQueryDto = {}): Promise<{ filename: string; body: string }> {
    const scope = await this.access.assertTab(viewer, 'people');
    if (scope.kind !== 'COMPANY') throw new ForbiddenException('The people list download is for HR and admins.');
    const list = query.list ?? 'moving';
    const data = await this.compute(scope, query, Number.MAX_SAFE_INTEGER);
    const rows = list === 'everyone' ? data.list.everyone.rows : data.list.moving.rows;
    return {
      filename: `people-${list === 'everyone' ? 'everyone' : 'joined-left-leaving'}-${data.range.fromMonth}-to-${data.range.toMonth}.csv`,
      body: peopleCsv(rows),
    };
  }

  private async compute(scope: Exclude<HrScope, { kind: 'NONE' }>, query: PeopleQueryDto, everyoneLimit?: number): Promise<PeopleTabData> {
    const today = this.tva.companyToday();
    const thisMonth = monthOf(today);
    const fyStart = this.tva.financialYearBounds().start.toISOString().slice(0, 7);
    const fromMonth = query.from ?? fyStart;
    const toMonth = query.to ?? thisMonth;
    if (toMonth > thisMonth) throw new BadRequestException('to cannot be after this month');
    if (fromMonth > toMonth) throw new BadRequestException('from must be on or before to');
    if (fromMonth < addMonths(toMonth, -(MAX_MONTHS - 1))) throw new BadRequestException(`the range can be at most ${MAX_MONTHS} months`);

    const where = this.scopes.userWhere(scope);
    const [rows, exits] = await Promise.all([
      this.prisma.user.findMany({ where, select: PERSON_SELECT }),
      this.prisma.exitCase.findMany({
        where: { withdrawnAt: null, state: { not: 'WITHDRAWN' }, user: where },
        select: { userId: true, resignedOn: true, lastWorkingDay: true },
      }) as Promise<ExitInput[]>,
    ]);
    const people: PersonInput[] = rows.map((r: any) => ({ ...r, role: r.role?.name ?? '', employmentState: r.employmentState ?? null }));

    return computePeopleTab({
      scope: scope.kind,
      canExportCsv: scope.kind === 'COMPANY',
      today,
      fyStartMonth: this.tva.financialYearStartMonth(),
      fromMonth,
      toMonth,
      departmentId: query.departmentId || null,
      type: query.type ?? null,
      search: query.search || null,
      everyoneLimit,
      people,
      exits,
      generatedAt: this.tva.now().toISOString(),
    });
  }
}
