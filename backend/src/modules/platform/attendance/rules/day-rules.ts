/**
 * What a day costs under the attendance and leave rules.
 *
 * Takes the evaluator's own result (what happened on the day) and adds the cut:
 * how much, why, and whether leave may pay for it. Pure. Which leave pays is
 * the ledger's answer, not this file's.
 */
import type { DailyAttendanceStatus, HalfDaySession, LeaveType } from '@prisma/client';
import type { DailyAttendanceResult, DayRuleResult, LeaveDayFacts } from '../evaluation/daily-attendance.types';
import {
  DAY_UNITS,
  secondsOf,
  toUnits,
  totalCut,
  unitsToDays,
  workedDayCut,
  type AttendanceRuleSet,
  type CutLine,
} from './attendance-rules';

/** The applied correction or imported sheet row that decided the day. */
export interface GoverningDecision {
  status: DailyAttendanceStatus | null;
  fromSheet: boolean;
  leaveType: LeaveType | null;
  halfDaySession: HalfDaySession | null;
  /** Set in a register with both times: priced by them. */
  byTimes?: boolean;
  /** Set in a register: the decision, not a leave request, says what the day is. */
  fromRegister?: boolean;
}

export interface DayRulesInput {
  rules: AttendanceRuleSet;
  ruleVersionId: string;
  leave: LeaveDayFacts | null;
  decision: GoverningDecision | null;
  /** Seconds after midnight, company time. */
  arrivalSeconds: number | null;
}

export const ATTENDED: ReadonlySet<string> = new Set(['PRESENT', 'LATE', 'LATE_EXEMPTED']);

const LEAVE_LABEL: Record<LeaveType, string> = {
  ANNUAL: 'Leave',
  SICK: 'Sick leave',
  EMERGENCY: 'Emergency leave',
  CASUAL: 'Casual leave',
  COMP_OFF: 'Comp off',
  UNPAID: 'Unpaid leave',
  OTHER: 'Leave',
};

export function applyDayRules(result: DailyAttendanceResult, input: DayRulesInput): DailyAttendanceResult {
  const { rules, leave, decision } = input;
  const units = (value: string) => toUnits(value)!;
  const out: DailyAttendanceResult = { ...result, exceptionFlags: [...result.exceptionFlags] };

  let lines: CutLine[] = [];
  let cut = 0;
  let leaveEligible = true;
  let decidedBy: DayRuleResult['decidedBy'] = 'AUTO';
  let leaveType: LeaveType | null = null;
  let halfDaySession: HalfDaySession | null = null;

  const charge = (added: CutLine[]) => {
    const total = totalCut(rules, added);
    lines = total.lines;
    cut = total.units;
  };
  /** A day, or half of one, on leave. Comp off costs nothing; unpaid leave is salary. */
  const onLeave = (type: LeaveType | null, half: boolean) => {
    leaveType = type;
    if (type === 'COMP_OFF') return charge([]);
    leaveEligible = type !== 'UNPAID';
    const label = LEAVE_LABEL[type ?? 'ANNUAL'];
    charge([{ rule: type === 'UNPAID' ? 'UNPAID' : 'LEAVE', label: half ? `${label}, half day` : label, units: half ? units(rules.cuts.halfDay) : DAY_UNITS }]);
  };

  const setLeave = decision?.fromRegister && (decision.status === 'LEAVE' || decision.status === 'LWP');
  switch (setLeave ? 'CORRECTED_WORKDAY' : result.calculationReason) {
    case 'HOLIDAY':
    case 'COMPANY_CLOSURE':
    case 'WEEKLY_OFF':
    case 'WORKED_ON_HOLIDAY':
    case 'WORKED_ON_WEEKLY_OFF':
      break;

    case 'APPROVED_PAID_LEAVE':
    case 'APPROVED_UNPAID_LEAVE':
    case 'APPROVED_PARTIALLY_FUNDED_LEAVE':
      decidedBy = 'LEAVE';
      // The type decides, not how the request was funded when it was approved:
      // the ledger works out from the days which part leave can pay.
      onLeave(leave?.leaveType ?? null, false);
      out.status = leave?.leaveType === 'UNPAID' ? 'LWP' : 'LEAVE';
      out.exceptionFlags = out.exceptionFlags.filter((f) => f !== 'PARTIALLY_FUNDED_LEAVE');
      break;

    case 'APPROVED_HALF_DAY_LEAVE':
      decidedBy = 'LEAVE';
      halfDaySession = leave?.halfDaySession ?? null;
      onLeave(leave?.leaveType ?? null, true);
      break;

    case 'PROVISIONAL_EMERGENCY_LEAVE':
    case 'APPROVED_LEAVE_SETTLEMENT_PENDING':
      // Not decided yet: nothing is cut while it waits.
      decidedBy = 'LEAVE';
      leaveType = leave?.leaveType ?? null;
      break;

    case 'UNREPORTED_ABSENCE_LWP':
      leaveEligible = false;
      charge([{ rule: 'UNPAID', label: '3 working days absent without informing', units: units(rules.cuts.absent) }]);
      break;

    case 'NO_EVIDENCE_ON_WORKING_DAY':
      charge([{ rule: 'ABSENT', label: 'Absent', units: units(rules.cuts.absent) }]);
      break;

    // Still working, or a punch is missing: no cut until the day is decided.
    case 'WORKDAY_IN_PROGRESS':
    case 'INCOMPLETE_PUNCH_PAIR':
      decidedBy = decision ? (decision.fromSheet ? 'IMPORT' : 'CORRECTION') : 'LIVE';
      break;

    default: {
      decidedBy = decision ? (decision.fromSheet ? 'IMPORT' : 'CORRECTION') : 'LIVE';
      halfDaySession = decision?.halfDaySession ?? null;
      const stated = decision?.status ?? null;
      const timed = input.arrivalSeconds !== null && result.presenceMinutes !== null;
      // A sheet that says "present" and gives both times is priced by the times.
      // A status HR chose for one person's day is HR's decision and stands.
      const byTimes = timed && (stated === null || ((decision!.fromSheet || decision!.byTimes) && ATTENDED.has(stated)));
      if (byTimes) {
        const worked = workedDayCut(rules, { arrivalSeconds: input.arrivalSeconds!, presenceMinutes: result.presenceMinutes! });
        lines = worked.lines;
        cut = worked.units;
        const half = worked.arrival === 'HALF_DAY' || worked.arrival === 'AFTER_HALF_DAY' || lines.some((l) => l.rule === 'REDUCED_HOURS' || l.rule === 'UNDER_MINIMUM_HOURS');
        out.status = half ? 'HALF_DAY' : 'PRESENT';
        out.requiredMinutes = worked.arrival === 'ON_TIME' || worked.arrival === 'LATE' ? rules.hours.fullDay : rules.hours.secondHalf;
        out.lateMinutes = Math.max(0, Math.ceil((input.arrivalSeconds! - secondsOf(rules.arrival.flexibleUntil)) / 60));
      } else if (stated === 'HALF_DAY') {
        if (decision!.leaveType) onLeave(decision!.leaveType, true);
        else charge([{ rule: 'HALF_DAY', label: 'Half day', units: units(rules.cuts.halfDay) }]);
      } else if (stated === 'ABSENT') {
        charge([{ rule: 'ABSENT', label: 'Absent', units: units(rules.cuts.absent) }]);
      } else if (stated === 'LEAVE') {
        onLeave(decision!.leaveType, false);
      } else if (stated === 'LWP') {
        onLeave('UNPAID', false);
      }
      // Anything else HR states (present, a holiday, a day off) costs nothing.
    }
  }

  out.cut = { units: cut, leaveEligible, detail: lines, ruleVersionId: input.ruleVersionId, decidedBy, leaveType, halfDaySession };
  // Provisional until the ledger has funded the day: a leave day is paid, any other cut is not.
  const paid = leaveType !== null && leaveEligible;
  out.leaveDeducted = paid ? unitsToDays(cut) : 0;
  out.lwpDeducted = paid ? 0 : unitsToDays(cut);
  if (out.evaluationState === 'NEEDS_REVIEW' && result.calculationReason === 'APPROVED_PARTIALLY_FUNDED_LEAVE' && out.exceptionFlags.length === 0) {
    out.evaluationState = 'CALCULATED';
    out.requiresReview = false;
  }
  return out;
}
