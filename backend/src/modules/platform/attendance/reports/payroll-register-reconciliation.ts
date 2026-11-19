import type { PayrollSummaryRow } from './payroll-aggregation';

/**
 * Register vs payroll reconciliation (P1-8).
 *
 * The monthly register (report-assembler) and the payroll summary
 * (payroll-aggregation) classify days with different rules: the register
 * keeps unverified and unevaluated days apart as unresolved and counts every
 * approved leave type; payroll counts by stored status and only CASUAL,
 * EMERGENCY and COMP_OFF leave. Which rules payroll should follow is a
 * business decision, so this changes neither: it shows where they differ,
 * per employee, before HR finalizes the month.
 */

export const RECONCILED_FIELDS = ['present', 'absent', 'halfDays', 'leave', 'unresolved'] as const;
export type ReconciledField = (typeof RECONCILED_FIELDS)[number];
export type ReconciledCounts = Record<ReconciledField, number>;

export interface RegisterCountsInput {
  daysPresent: number;
  daysAbsent: number;
  halfDays: number;
  leaveDays: number;
  unresolvedDays: number;
}

export interface ReconciliationMismatch {
  userId: string;
  name: string;
  field: ReconciledField;
  register: number;
  payroll: number;
}

export interface PayrollRegisterReconciliation {
  consistent: boolean;
  employeesCompared: number;
  /** In one report but not the other (different population rules). */
  onlyInRegister: string[];
  onlyInPayroll: string[];
  mismatches: ReconciliationMismatch[];
}

export function payrollCounts(row: PayrollSummaryRow): ReconciledCounts {
  return {
    present: row.present,
    absent: row.absent,
    halfDays: row.halfDays,
    leave: row.casualLeave + row.emergencyLeave + row.compOff,
    unresolved: row.unresolvedDays,
  };
}

export function registerCounts(row: RegisterCountsInput): ReconciledCounts {
  return {
    present: row.daysPresent,
    absent: row.daysAbsent,
    halfDays: row.halfDays,
    leave: row.leaveDays,
    unresolved: row.unresolvedDays,
  };
}

export function reconcilePayrollWithRegister(
  register: Array<{ userId: string; name: string; counts: ReconciledCounts }>,
  payroll: Array<{ userId: string; name: string; counts: ReconciledCounts }>,
): PayrollRegisterReconciliation {
  const payrollById = new Map(payroll.map((p) => [p.userId, p]));
  const registerIds = new Set(register.map((r) => r.userId));
  const mismatches: ReconciliationMismatch[] = [];
  let employeesCompared = 0;
  for (const r of register) {
    const p = payrollById.get(r.userId);
    if (!p) continue;
    employeesCompared += 1;
    for (const field of RECONCILED_FIELDS) {
      if (r.counts[field] !== p.counts[field]) {
        mismatches.push({ userId: r.userId, name: r.name, field, register: r.counts[field], payroll: p.counts[field] });
      }
    }
  }
  const onlyInRegister = register.filter((r) => !payrollById.has(r.userId)).map((r) => r.userId);
  const onlyInPayroll = payroll.filter((p) => !registerIds.has(p.userId)).map((p) => p.userId);
  return {
    consistent: mismatches.length === 0 && onlyInRegister.length === 0 && onlyInPayroll.length === 0,
    employeesCompared,
    onlyInRegister,
    onlyInPayroll,
    mismatches,
  };
}
