import { LeadAccessPolicy } from '../leads/lead-access.policy';
import { crmDisplayName } from '../common/sales-crm-person';
import { hasAction } from '../common/sales-crm-record-access';

/**
 * What a deal looks like to the client (WP-14). The money is `value_next` (numeric(15,2), read as a number); the Float column,
 * the migration evidence and the attribution department and team never leave the server. Money is `null` for a person who
 * may not see it (`dealMoneyRule`).
 */

const HIDDEN_FIELDS = ['value', 'valueNext', 'legacyId', 'legacyWonById', 'migrationBatchId', 'wonByDepartmentId', 'wonByTeamId', 'lead', 'wonBy'] as const;

export interface DealView {
  [key: string]: unknown;
}

/** Whether a deal was paid: people who work on deals or may see their amounts. Owning the lead is not enough (Pre-Sales owns leads). */
export function canSeePayments(user: any): boolean {
  return hasAction(user, 'deals.work') || hasAction(user, 'deals.amount.view');
}

/**
 * Whose deal amounts a person sees: all with `deals.amount.view`; with `deals.work`, those on the leads they own; otherwise
 * none (owner, 31 Dec 2026: Pre-Sales does not see the value of their own leads' deals).
 */
export function dealMoneyRule(user: any): { canViewAll: boolean; actorId: string | null } {
  return { canViewAll: hasAction(user, 'deals.amount.view'), actorId: canSeePayments(user) ? user.id ?? null : null };
}

export function canViewDealMoney(lead: { ownerId?: string | null }, user: any): boolean {
  const rule = dealMoneyRule(user);
  return rule.canViewAll || (rule.actorId !== null && lead?.ownerId === rule.actorId);
}

export function toDealView(deal: any, lead: { ownerId?: string | null; id?: string; company?: string; leadStage?: string | null; owner?: { id: string; name: string } | null }, user: any, policy: LeadAccessPolicy): DealView {
  const view: DealView = { ...deal };
  for (const key of HIDDEN_FIELDS) delete view[key];
  view.value = canViewDealMoney(lead, user) ? Number(deal.valueNext ?? deal.value ?? 0) : null;
  if (!canSeePayments(user)) view.paymentStatus = null;
  view.access = { canEdit: policy.canMutate(lead, user), canViewMoney: canViewDealMoney(lead, user) };
  return view;
}

/** A deal with the lead it belongs to (the Deals page rows). */
export function toDealRowView(deal: any, user: any, policy: LeadAccessPolicy): DealView {
  const lead = deal.lead ?? {};
  const view = toDealView(deal, lead, user, policy);
  view.lead = { id: lead.id ?? deal.leadId, company: lead.company ?? null, stage: lead.leadStage ?? null, ownerId: lead.ownerId ?? null, ownerName: crmDisplayName(lead.owner) };
  return view;
}
