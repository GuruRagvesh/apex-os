import { redactFields } from '../common/sales-crm-record-access';
import { REQUIREMENT_BUDGET_FIELDS, REQUIREMENT_TRAINER_BUDGET_FIELDS } from './requirement.constants';
import { RequirementAccessPolicy } from './requirement-access.policy';

const decimal = (value: any): string | null => (value === null || value === undefined ? null : value.toString());
const PERSON = { select: { id: true, name: true } } as const;

/** Relations every requirement read loads, so every payload carries the same shape. */
export const REQUIREMENT_INCLUDE = {
  lead: { select: { id: true, company: true, ownerId: true } },
  client: { select: { id: true, companyName: true } },
  poc: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, designation: true } },
  owner: PERSON,
  sourcingLead: PERSON,
  createdBy: PERSON,
} as const;

export interface RequirementAccessFlags {
  canEdit: boolean;
  canMutateBudget: boolean;
  canContribute: boolean;
  canSource: boolean;
  canDeliver: boolean;
}

/**
 * The fields of one requirement as every payload shows them. Money is redacted here, once: budgets by the budget
 * rule, the trainer budget by the trainer-rate rule (hidden values are `null`, never 0).
 */
export function toRequirementBase(requirement: any, user: any, policy: RequirementAccessPolicy, access?: RequirementAccessFlags) {
  let view: Record<string, any> = {
    id: requirement.id,
    code: requirement.code,
    title: requirement.title,
    details: requirement.details,
    priority: requirement.priority,
    status: requirement.status,
    timeline: requirement.timeline,
    origin: requirement.origin,
    sourcingState: requirement.sourcingState,
    category: requirement.category,
    technologies: requirement.technologyOrTopic ? String(requirement.technologyOrTopic).split(',').map((item: string) => item.trim()).filter(Boolean) : [],
    deliveryMode: requirement.deliveryMode,
    location: requirement.location,
    batchSize: requirement.batchSize,
    numberOfBatches: requirement.numberOfBatches,
    costMode: requirement.costMode,
    trainingDuration: decimal(requirement.trainingDuration),
    customTrainingCategory: requirement.customTrainingCategory,
    trainingStartDate: requirement.trainingStartDate,
    trainingEndDate: requirement.trainingEndDate,
    requirementBudget: decimal(requirement.requirementBudget),
    commercialValue: decimal(requirement.commercialValue),
    costPerUnit: decimal(requirement.costPerUnit),
    trainerBudget: decimal(requirement.trainerBudget),
    lead: requirement.lead ? { id: requirement.lead.id, company: requirement.lead.company } : null,
    client: requirement.client ?? null,
    poc: requirement.poc ?? null,
    owner: requirement.owner ?? null,
    sourcingLead: requirement.sourcingLead ?? null,
    createdBy: requirement.createdBy ?? null,
    transferredAt: requirement.transferredAt,
    createdAt: requirement.createdAt,
    /** The version token: send it back as `expectedUpdatedAt` when saving. */
    updatedAt: requirement.updatedAt,
  };
  view = redactFields(view, REQUIREMENT_BUDGET_FIELDS as any, policy.canSeeBudget(user, requirement));
  view = redactFields(view, REQUIREMENT_TRAINER_BUDGET_FIELDS as any, policy.canSeeTrainerRates(user, requirement));
  return access ? { ...view, access } : view;
}

export async function accessFlags(policy: RequirementAccessPolicy, user: any, requirement: any): Promise<RequirementAccessFlags> {
  const [canEdit, canMutateBudget, canContribute, canSource, canDeliver] = await Promise.all([
    policy.canEdit(user, requirement),
    policy.canMutateBudget(user, requirement),
    policy.canContribute(user, requirement),
    policy.canSource(user, requirement),
    policy.canDeliver(user, requirement),
  ]);
  return { canEdit, canMutateBudget, canContribute, canSource, canDeliver };
}
