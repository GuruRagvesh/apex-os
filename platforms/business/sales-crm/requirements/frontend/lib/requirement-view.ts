// Sales CRM Requirements — view helpers (WP-12). Formatting shared with Clients and Trainers lives in
// @apex/sales-crm-shared/lib/crm-format; this file only adds what is specific to requirements and sourcing.

import type { RequirementDetail, RequirementFields, RequirementQueueView, RequirementTrainerStatus, UpdateRequirementInput } from "@apex/sales-crm-shared";

export const PRIORITIES = ["High", "Medium", "Low"] as const;

export const REQUIREMENT_STATUS_OPTIONS = [
  "Requirement Received", "New Requirement", "In Discussion", "Fulfillment", "Proposal", "Deal",
  "Pending", "Under Review", "Approved", "Scheduled", "In Progress", "Completed", "On Hold", "Cancelled",
] as const;

export const FULFILLED_STATUS_OPTIONS = ["Fulfillment", "Scheduled", "In Progress", "Completed", "On Hold", "Cancelled"] as const;

export const QUEUE_VIEWS: ReadonlyArray<{ value: RequirementQueueView; label: string }> = [
  { value: "all", label: "All" },
  { value: "unsourced", label: "Needs trainers" },
  { value: "review", label: "In review" },
  { value: "approved", label: "Approved" },
  { value: "delayed", label: "Delayed" },
  { value: "legacy", label: "Legacy" },
];

export const DOCUMENT_CATEGORIES: ReadonlyArray<{ value: string; label: string }> = [
  { value: "CLIENT_PO", label: "Client PO" },
  { value: "TRAINER_PO", label: "Trainer PO" },
  { value: "CLIENT_INVOICE", label: "Client invoice" },
  { value: "TRAINER_INVOICE", label: "Trainer invoice" },
  { value: "EMPANELMENT_DOCUMENT", label: "Empanelment document" },
  { value: "OTHER", label: "Other" },
];

export const MANUAL_ACTIVITY_TYPES: ReadonlyArray<{ value: string; label: string }> = [
  { value: "CALL", label: "Call" },
  { value: "EMAIL", label: "Email" },
  { value: "MEETING", label: "Meeting" },
  { value: "NOTE", label: "Note" },
];

export function documentCategoryLabel(category: string): string {
  return DOCUMENT_CATEGORIES.find((item) => item.value === category)?.label ?? category;
}

export function mappingStatusLabel(status: RequirementTrainerStatus): string {
  return { SELECTED: "Selected", REVIEWING: "In review", APPROVED: "Approved", REJECTED: "Rejected", WAITING: "Waiting" }[status] ?? status;
}

export function mappingTone(status: RequirementTrainerStatus): "success" | "warning" | "danger" {
  return status === "APPROVED" ? "success" : status === "REJECTED" ? "danger" : "warning";
}

export function priorityTone(priority: string): "danger" | "warning" | "success" {
  return priority === "High" ? "danger" : priority === "Medium" ? "warning" : "success";
}

export function personLabel(person: { name?: string | null } | null | undefined, fallback = "Not assigned"): string {
  return person?.name?.trim() || fallback;
}

/** The mapping that is approved right now: the value an approval must quote back as `expectedApprovedMappingId`. */
export function approvedMappingId(detail: Pick<RequirementDetail, "trainers">): string | null {
  return detail.trainers.find((mapping) => mapping.status === "APPROVED")?.id ?? null;
}

// ── the form ────────────────────────────────────────────────────────────────

export interface RequirementFormState {
  title: string;
  details: string;
  priority: string;
  status: string;
  timeline: string;
  category: string;
  technologies: string;
  deliveryMode: string;
  location: string;
  batchSize: string;
  trainingStartDate: string;
  trainingEndDate: string;
  requirementBudget: string;
  trainerBudget: string;
  numberOfBatches: string;
  trainingDuration: string;
  costMode: string;
  costPerUnit: string;
  sourcingLeadId: string;
}

export type RequirementFormErrors = Partial<Record<keyof RequirementFormState | "client" | "poc", string>>;

export const EMPTY_REQUIREMENT_FORM: RequirementFormState = {
  title: "", details: "", priority: "Medium", status: "", timeline: "", category: "", technologies: "", deliveryMode: "", location: "", batchSize: "",
  trainingStartDate: "", trainingEndDate: "", requirementBudget: "", trainerBudget: "", numberOfBatches: "", trainingDuration: "", costMode: "PER_DAY", costPerUnit: "", sourcingLeadId: "",
};

const dateOnly = (value: string | null | undefined) => (value ? value.slice(0, 10) : "");
const moneyText = (value: string | null) => (value === null ? "" : String(Number(value)));

/** The editable form for a loaded requirement. Hidden money (null) starts blank and is never sent unless typed. */
export function formFromRequirement(requirement: RequirementDetail): RequirementFormState {
  return {
    title: requirement.title, details: requirement.details ?? "", priority: requirement.priority, status: requirement.status, timeline: requirement.timeline ?? "",
    category: requirement.category ?? "", technologies: requirement.technologies.join(", "), deliveryMode: requirement.deliveryMode ?? "", location: requirement.location ?? "",
    batchSize: requirement.batchSize === null ? "" : String(requirement.batchSize), trainingStartDate: dateOnly(requirement.trainingStartDate), trainingEndDate: dateOnly(requirement.trainingEndDate),
    requirementBudget: moneyText(requirement.requirementBudget), trainerBudget: moneyText(requirement.trainerBudget),
    numberOfBatches: requirement.numberOfBatches === null ? "" : String(requirement.numberOfBatches),
    trainingDuration: requirement.trainingDuration === null ? "" : String(requirement.trainingDuration),
    costMode: requirement.costMode ?? "PER_DAY", costPerUnit: moneyText(requirement.costPerUnit), sourcingLeadId: requirement.sourcingLead?.id ?? "",
  };
}

export function parseTechnologies(text: string): string[] {
  return Array.from(new Set(text.split(",").map((item) => item.trim()).filter(Boolean)));
}

export function validateRequirementForm(form: RequirementFormState): RequirementFormErrors {
  const errors: RequirementFormErrors = {};
  if (!form.title.trim()) errors.title = "Give the requirement a title";
  else if (form.title.trim().length > 250) errors.title = "Use 250 characters or fewer";
  for (const key of ["batchSize", "numberOfBatches"] as const) {
    if (form[key].trim() && !/^[1-9]\d*$/.test(form[key].trim())) errors[key] = "Enter a whole number of 1 or more";
  }
  for (const key of ["requirementBudget", "trainerBudget", "trainingDuration", "costPerUnit"] as const) {
    if (form[key].trim() && !(Number.isFinite(Number(form[key])) && Number(form[key]) >= 0)) errors[key] = "Enter an amount of 0 or more";
  }
  if (form.trainingStartDate && form.trainingEndDate && form.trainingEndDate < form.trainingStartDate) errors.trainingEndDate = "The end date cannot be before the start date";
  return errors;
}

function fieldsFromForm(form: RequirementFormState): Omit<RequirementFields, "title"> & { title: string } {
  const text = (value: string) => (value.trim() === "" ? undefined : value.trim());
  const number = (value: string) => (value.trim() === "" ? undefined : Number(value));
  return {
    title: form.title.trim(), details: text(form.details), priority: form.priority || undefined, status: text(form.status), timeline: text(form.timeline), category: text(form.category),
    technologies: parseTechnologies(form.technologies), deliveryMode: text(form.deliveryMode), location: text(form.location), batchSize: number(form.batchSize),
    trainingStartDate: text(form.trainingStartDate), trainingEndDate: text(form.trainingEndDate), requirementBudget: number(form.requirementBudget), trainerBudget: number(form.trainerBudget),
    numberOfBatches: number(form.numberOfBatches), trainingDuration: number(form.trainingDuration), costMode: text(form.costMode), costPerUnit: number(form.costPerUnit), sourcingLeadId: text(form.sourcingLeadId),
  };
}

/** What a new requirement sends (blank fields are left out). */
export function createFieldsFromForm(form: RequirementFormState): RequirementFields {
  return Object.fromEntries(Object.entries(fieldsFromForm(form)).filter(([, value]) => value !== undefined && !(Array.isArray(value) && value.length === 0))) as unknown as RequirementFields;
}

/** Only the fields the person changed, plus the version that was loaded (the stale-edit guard). Budget fields are sent only when the server showed them. */
export function changesFromForm(form: RequirementFormState, initial: RequirementFormState, expectedUpdatedAt: string): UpdateRequirementInput | null {
  const next = fieldsFromForm(form) as Record<string, unknown>;
  const before = fieldsFromForm(initial) as Record<string, unknown>;
  const changed: Record<string, unknown> = {};
  for (const key of Object.keys(next)) {
    if (JSON.stringify(next[key]) !== JSON.stringify(before[key]) && next[key] !== undefined) changed[key] = next[key];
  }
  return Object.keys(changed).length === 0 ? null : ({ ...changed, expectedUpdatedAt } as UpdateRequirementInput);
}
