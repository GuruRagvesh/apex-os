/**
 * Departments whose people are never counted in HR Management (owner decision,
 * 4 Dec 2026: test accounts sit in the "Testing" department). Exact department
 * names. A proper test-account flag comes later; until then this is the one
 * place to change.
 */
export const EXCLUDED_DEPARTMENT_NAMES: readonly string[] = Object.freeze(['Testing']);
