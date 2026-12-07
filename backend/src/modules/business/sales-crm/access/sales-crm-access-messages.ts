import { SALES_CRM_FUNCTION_LABEL } from './sales-crm-access.constants';
import { SalesCrmEntitlement } from './sales-crm-entitlement';

/**
 * What a person is told when their Sales CRM access changes. Pure, so the
 * admin API, Review Queue decisions and the scheduled reconciler all word a
 * change the same way. Messages never carry internal ids, scope ids or the
 * admin's reason.
 */
export interface AccessChangeMessage {
  kind: 'GAINED' | 'LOST' | 'SCHEDULED' | 'EXPIRED' | 'DENIED' | 'FUNCTIONS_CHANGED' | 'SCOPE_CHANGED';
  title: string;
  message: string;
  type: 'INFO' | 'SUCCESS' | 'WARNING';
  /** Send the CRM-access email as well (only when workspace access is gained). */
  email: boolean;
}

export function functionLabels(functions: readonly string[]): string {
  return functions.map((fn) => (SALES_CRM_FUNCTION_LABEL as Record<string, string>)[fn] ?? fn).join(', ');
}

export function fingerprintFunctions(e: Pick<SalesCrmEntitlement, 'functions'>): string {
  return [...e.functions].sort().join(',');
}

export function fingerprintScope(e: Pick<SalesCrmEntitlement, 'scope'>): string {
  const s = e.scope;
  return `${s.level}|${[...s.departmentIds].sort().join(',')}|${[...s.teamIds].sort().join(',')}|${s.overridden ? 1 : 0}`;
}

export interface EntitlementLike {
  hasWorkspaceAccess: boolean;
  status: string;
  accessSource: string;
  startsAt: string | null;
  functionsKey: string;
  scopeKey: string;
  functions: readonly string[];
}

export function toLike(e: SalesCrmEntitlement): EntitlementLike {
  return {
    hasWorkspaceAccess: e.hasWorkspaceAccess,
    status: e.status,
    accessSource: e.accessSource,
    startsAt: e.startsAt,
    functionsKey: fingerprintFunctions(e),
    scopeKey: fingerprintScope(e),
    functions: e.functions,
  };
}

export function describeAccessChange(before: EntitlementLike, after: EntitlementLike): AccessChangeMessage | null {
  const fnList = functionLabels(after.functions) || 'none yet';
  if (!before.hasWorkspaceAccess && after.hasWorkspaceAccess) {
    const via = after.accessSource === 'DEPARTMENT_DEFAULT' ? ' through your department' : '';
    return { kind: 'GAINED', title: 'Sales CRM access granted', message: `You now have access to the Sales CRM workspace${via}. Functions: ${fnList}.`, type: 'SUCCESS', email: true };
  }
  if (before.hasWorkspaceAccess && !after.hasWorkspaceAccess) {
    if (after.status === 'ACCOUNT_INACTIVE') return null; // the account change is the message
    if (after.status === 'EXPIRED') return { kind: 'EXPIRED', title: 'Sales CRM access expired', message: 'Your temporary Sales CRM access has ended. Your Apex OS account is not affected.', type: 'WARNING', email: false };
    if (after.status === 'EXPLICIT_DENY') return { kind: 'DENIED', title: 'Sales CRM access removed', message: 'Your access to the Sales CRM workspace has been turned off. Your Apex OS account is not affected.', type: 'WARNING', email: false };
    if (after.status === 'SCHEDULED') return { kind: 'SCHEDULED', title: 'Sales CRM access scheduled', message: `Your Sales CRM access is scheduled to start on ${companyDay(after.startsAt)}.`, type: 'INFO', email: false };
    return { kind: 'LOST', title: 'Sales CRM access removed', message: 'Your access to the Sales CRM workspace has been removed. Your Apex OS account is not affected.', type: 'WARNING', email: false };
  }
  if (!after.hasWorkspaceAccess && after.status === 'SCHEDULED' && (before.status !== 'SCHEDULED' || before.startsAt !== after.startsAt)) {
    return { kind: 'SCHEDULED', title: 'Sales CRM access scheduled', message: `Your Sales CRM access is scheduled to start on ${companyDay(after.startsAt)}.`, type: 'INFO', email: false };
  }
  if (after.hasWorkspaceAccess && before.functionsKey !== after.functionsKey) {
    return { kind: 'FUNCTIONS_CHANGED', title: 'Sales CRM functions updated', message: `Your Sales CRM functions are now: ${fnList}.`, type: 'INFO', email: true };
  }
  if (after.hasWorkspaceAccess && before.scopeKey !== after.scopeKey) {
    return { kind: 'SCOPE_CHANGED', title: 'Sales CRM visibility updated', message: 'The set of Sales CRM records you can see has changed.', type: 'INFO', email: false };
  }
  return null;
}

/** The company-calendar day (YYYY-MM-DD) an instant falls on. */
export function companyDay(iso: string | Date | null | undefined): string {
  if (!iso) return '';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: process.env.COMPANY_TIMEZONE || 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** The last company day covered by an exclusive end instant (expiry). */
export function lastCompanyDay(iso: string | Date | null | undefined): string {
  if (!iso) return '';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return companyDay(new Date(d.getTime() - 1));
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

export function frontendBaseUrl(): string | null {
  const raw = (process.env.FRONTEND_URL || '').trim().replace(/\/$/, '');
  return /^https?:\/\//.test(raw) ? raw : null;
}
