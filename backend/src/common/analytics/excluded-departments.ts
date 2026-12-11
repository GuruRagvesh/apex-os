import type { Prisma } from '@prisma/client';

/**
 * Departments whose people are never counted in any analytics page: HR
 * Management, Work and Productivity, Team (owner decision, 4 Dec 2026: test
 * accounts sit in the "Testing" department). Exact department names. A proper
 * test-account flag comes later; until then this is the one place to change.
 */
export const EXCLUDED_DEPARTMENT_NAMES: readonly string[] = Object.freeze(['Testing']);

/** People outside the excluded departments (people with no department stay in). */
export function notExcludedDepartmentWhere(): Prisma.UserWhereInput {
  return { OR: [{ departmentId: null }, { department: { is: { name: { notIn: [...EXCLUDED_DEPARTMENT_NAMES] } } } }] };
}
