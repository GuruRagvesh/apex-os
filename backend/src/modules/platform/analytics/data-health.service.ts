import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { TVAService } from '../../../common/services/tva.service';
import { AccessPolicyService } from '../../../common/services/access-policy.service';

const OPEN_SESSION_STATUSES = ['WORKING', 'LOGGED_IN', 'ON_BREAK', 'IDLE'];

export interface DataHealth {
  businessDate: string;
  generatedAt: string;
  attendance: {
    /** NEEDS_REVIEW days by age. A day only leaves review through a correction. */
    needsReview: { today: number; days1to7: number; days8to30: number; olderThan30: number; total: number };
    /** CALCULATED, unlocked days before yesterday: missed by the nightly finalize. */
    unfinalizedBeforeYesterday: number;
  };
  people: {
    active: number;
    missingJoiningDate: number;
    missingEmployeeId: number;
    /** Neither a team lead nor a reporting manager code is set. */
    noSupervisorLink: number;
    /** A code is set but matches no user's employee ID, so routing cannot use it. */
    unresolvedSupervisorLink: number;
  };
  sessions: {
    /** Still open (no logout) from an earlier business day. */
    openFromEarlierDays: number;
    /** Logged out but still labelled as open. */
    loggedOutButLabelledOpen: number;
  };
  reviews: { waiting: number; waitingOver7Days: number; waitingOver30Days: number };
}

/**
 * Data-health counts for HR and Admin (P0-6).
 *
 * Counts only: no names, ids or rows leave this service. Each number is a
 * work queue for somebody, and an analytics figure built over the same data
 * is not trustworthy while it is large.
 */
@Injectable()
export class DataHealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly accessPolicy: AccessPolicyService,
  ) {}

  async summary(actor: any): Promise<DataHealth> {
    // Older tokens may not carry isHR, so the stored account decides.
    const hydrated = await this.accessPolicy.hydrateUser(actor);
    if (!this.accessPolicy.isHrOrAdmin(hydrated)) {
      throw new ForbiddenException('Data health is available to HR and administrators');
    }

    const today = this.tva.companyToday();
    const day = (offset: number) => this.dateOnly(this.shift(today, offset));
    const now = this.tva.now();
    const daysAgo = (n: number) => new Date(now.getTime() - n * 24 * 60 * 60 * 1000);
    const review = { evaluationState: 'NEEDS_REVIEW' as const };

    const [nrToday, nr1to7, nr8to30, nrOlder, unfinalized] = await Promise.all([
      this.prisma.dailyAttendance.count({ where: { ...review, date: day(0) } }),
      this.prisma.dailyAttendance.count({ where: { ...review, date: { gte: day(-7), lt: day(0) } } }),
      this.prisma.dailyAttendance.count({ where: { ...review, date: { gte: day(-30), lt: day(-7) } } }),
      this.prisma.dailyAttendance.count({ where: { ...review, date: { lt: day(-30) } } }),
      this.prisma.dailyAttendance.count({ where: { evaluationState: 'CALCULATED', locked: false, date: { lt: day(-1) } } }),
    ]);

    const people = await this.prisma.user.findMany({
      where: { isActive: true, isSystemAccount: false },
      select: { joiningDate: true, employeeId: true, teamLeadName: true, reportingManager: true },
    });
    const codes = [...new Set(people.flatMap((p) => [p.teamLeadName, p.reportingManager]).filter((c): c is string => !!c))];
    const known = new Set(
      codes.length
        ? (await this.prisma.user.findMany({ where: { employeeId: { in: codes } }, select: { employeeId: true } }))
            .map((u) => u.employeeId)
        : [],
    );

    const [openEarlier, mislabelled, waiting, waiting7, waiting30] = await Promise.all([
      this.prisma.workSession.count({ where: { logoutAt: null, date: { lt: day(0) } } }),
      this.prisma.workSession.count({ where: { logoutAt: { not: null }, status: { in: OPEN_SESSION_STATUSES } } }),
      this.prisma.ticket.count({ where: { status: 'REVIEW' } }),
      this.prisma.ticket.count({ where: { status: 'REVIEW', submittedAt: { lt: daysAgo(7) } } }),
      this.prisma.ticket.count({ where: { status: 'REVIEW', submittedAt: { lt: daysAgo(30) } } }),
    ]);

    return {
      businessDate: today,
      generatedAt: now.toISOString(),
      attendance: {
        needsReview: { today: nrToday, days1to7: nr1to7, days8to30: nr8to30, olderThan30: nrOlder, total: nrToday + nr1to7 + nr8to30 + nrOlder },
        unfinalizedBeforeYesterday: unfinalized,
      },
      people: {
        active: people.length,
        missingJoiningDate: people.filter((p) => !p.joiningDate).length,
        missingEmployeeId: people.filter((p) => !p.employeeId).length,
        noSupervisorLink: people.filter((p) => !p.teamLeadName && !p.reportingManager).length,
        unresolvedSupervisorLink: people.filter((p) =>
          [p.teamLeadName, p.reportingManager].some((c) => !!c && !known.has(c)),
        ).length,
      },
      sessions: { openFromEarlierDays: openEarlier, loggedOutButLabelledOpen: mislabelled },
      reviews: { waiting, waitingOver7Days: waiting7, waitingOver30Days: waiting30 },
    };
  }

  private dateOnly(businessDate: string) {
    return this.tva.companyDateOnly(new Date(`${businessDate}T00:00:00.000Z`));
  }

  private shift(date: string, days: number) {
    const d = new Date(`${date}T12:00:00.000Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }
}
