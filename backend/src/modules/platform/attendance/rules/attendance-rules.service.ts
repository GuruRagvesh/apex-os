import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import { EventLoggerService } from '../../../../common/services/event-logger.service';
import { DEFAULT_RULES, parseRules, RulesInvalidError, type AttendanceRuleSet } from './attendance-rules';

export interface GoverningRules {
  id: string;
  version: number;
  effectiveFrom: string;
  rules: AttendanceRuleSet;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The dated versions of the attendance and leave rules.
 *
 * A version is never edited. A change is a new version, so every past result
 * can still be explained by the version that decided it. With no version saved,
 * rulesOn() answers null and attendance works as it did before the rules.
 */
@Injectable()
export class AttendanceRulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly access: AccessPolicyService,
    private readonly events: EventLoggerService,
  ) {}

  /** Newest first. Read once per few seconds: an evaluation run asks for every day. */
  private cached: { at: number; rows: GoverningRules[] } | null = null;

  async versions(): Promise<GoverningRules[]> {
    if (this.cached && Date.now() - this.cached.at < 5_000) return this.cached.rows;
    let rows: any[] = [];
    try {
      rows = await this.prisma.attendanceRuleVersion.findMany({ orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }] });
    } catch (error: any) {
      // The migration has not been run yet: no rules, as before.
      if (error?.code !== 'P2021') throw error;
    }
    const parsed = rows.map((r) => ({
      id: r.id,
      version: r.version,
      effectiveFrom: r.effectiveFrom.toISOString().slice(0, 10),
      rules: parseRules(r.rules),
    }));
    this.cached = { at: Date.now(), rows: parsed };
    return parsed;
  }

  /** The version that governs a day: the newest one starting on or before it. */
  async rulesOn(businessDate: string): Promise<GoverningRules | null> {
    return (await this.versions()).find((v) => v.effectiveFrom <= businessDate) ?? null;
  }

  /**
   * The version whose leave figures apply to a financial year: the one in force
   * when the year starts, else the first to start inside it. Null = the rules
   * do not reach that year, and leave is counted from leave requests as before.
   */
  async rulesForYear(yearStart: string, yearEnd: string): Promise<GoverningRules | null> {
    const atStart = await this.rulesOn(yearStart);
    if (atStart) return atStart;
    const inside = (await this.versions()).filter((v) => v.effectiveFrom <= yearEnd);
    const first = inside.map((v) => v.effectiveFrom).sort()[0];
    return inside.find((v) => v.effectiveFrom === first) ?? null;
  }

  assertMayManage(actor: any) {
    if (!this.access.isHrOrAdmin(actor)) throw new ForbiddenException('Only HR or an administrator can manage the attendance and leave rules.');
  }

  /** What the settings page shows. */
  async overview(actor: any) {
    this.assertMayManage(actor);
    const today = this.tva.companyToday();
    const rows = await this.prisma.attendanceRuleVersion.findMany({ orderBy: { version: 'desc' } });
    const current = await this.rulesOn(today);
    const year = this.tva.financialYearBounds();
    return {
      started: rows.length > 0,
      current: current ?? null,
      /** The confirmed rulebook, offered as the first version. */
      defaults: DEFAULT_RULES,
      suggestedStart: this.tva.companyBusinessDate(year.start),
      year: { from: this.tva.companyBusinessDate(year.start), to: this.tva.companyBusinessDate(year.end) },
      can: { change: true, recalculate: this.access.isAdmin(actor) },
      versions: rows.map((r) => ({
        id: r.id,
        version: r.version,
        effectiveFrom: r.effectiveFrom.toISOString().slice(0, 10),
        rules: r.rules,
        reason: r.reason,
        by: r.createdByName,
        at: r.createdAt.toISOString(),
      })),
    };
  }

  /** Saves a new version. Days already worked out change only through a recalculation. */
  async save(actor: any, body: { rules?: unknown; effectiveFrom?: string; reason?: string }) {
    this.assertMayManage(actor);
    const effectiveFrom = String(body?.effectiveFrom ?? '');
    if (!DAY.test(effectiveFrom) || Number.isNaN(Date.parse(`${effectiveFrom}T00:00:00.000Z`))) {
      throw new BadRequestException('Choose the day the rules start from.');
    }
    const reason = String(body?.reason ?? '').trim();
    if (reason.length < 5 || reason.length > 500) throw new BadRequestException('Write a short reason for this change (5 to 500 characters).');
    let rules: AttendanceRuleSet;
    try {
      rules = parseRules(body?.rules);
    } catch (error) {
      if (error instanceof RulesInvalidError) throw new BadRequestException(error.message);
      throw error;
    }
    const actorId = actor?.id ?? actor?.sub;
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('attendance-rule-versions'))`;
      const last = await tx.attendanceRuleVersion.findFirst({ orderBy: { version: 'desc' }, select: { version: true } });
      return tx.attendanceRuleVersion.create({
        data: {
          version: (last?.version ?? 0) + 1,
          effectiveFrom: new Date(`${effectiveFrom}T00:00:00.000Z`),
          rules: rules as any,
          reason,
          createdById: actorId,
          createdByName: actor?.name ?? 'Unknown',
        },
      });
    });
    this.cached = null;
    this.events
      .log({
        actorId,
        entityType: 'AttendanceRuleVersion',
        entityId: row.id,
        action: 'ATTENDANCE_RULES_SAVED' as any,
        metadata: { version: row.version, effectiveFrom, reason },
      })
      .catch(() => {});
    return { id: row.id, version: row.version, effectiveFrom };
  }
}
