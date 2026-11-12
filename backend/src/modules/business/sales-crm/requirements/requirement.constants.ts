/** Requirement constants. WP-12 owns them; clients and trainers never copy them. */

/** The 14 values of the `sales_requirements_status_check` constraint. */
export const REQUIREMENT_STATUSES = [
  'Requirement Received', 'New Requirement', 'In Discussion', 'Fulfillment', 'Proposal', 'Deal',
  'Pending', 'Under Review', 'Approved', 'Scheduled', 'In Progress', 'Completed', 'On Hold', 'Cancelled',
] as const;

export const FULFILLED_REQUIREMENT_STATUSES = ['Fulfillment', 'Scheduled', 'In Progress', 'Completed', 'On Hold', 'Cancelled'] as const;
/** Fulfilment statuses that need a transferred (or direct) requirement. */
export const FULFILMENT_READY_STATUSES = ['Scheduled', 'In Progress', 'Completed'] as const;

export const REQUIREMENT_PRIORITIES = ['High', 'Medium', 'Low'] as const;

export const REQUIREMENT_ACTIVITY_TYPES = [
  'CREATED', 'UPDATED', 'TRAINER_SELECTED', 'TRAINER_APPROVED', 'TRAINER_REJECTED', 'TRANSFERRED_TO_PIPELINE', 'STATUS_CHANGED', 'CALL', 'EMAIL', 'MEETING', 'NOTE',
] as const;
/** What a person may log by hand; the others are written by the system. */
export const MANUAL_ACTIVITY_TYPES = ['CALL', 'EMAIL', 'MEETING', 'NOTE'] as const;

export const REQUIREMENT_DOCUMENT_TYPES = ['CLIENT_PO', 'TRAINER_PO', 'CLIENT_INVOICE', 'TRAINER_INVOICE', 'EMPANELMENT_DOCUMENT', 'OTHER'] as const;
export const REQUIRED_TRANSFER_DOCUMENT_TYPES = ['CLIENT_PO', 'TRAINER_PO'] as const;

export const REQUIREMENT_NOTE_VISIBILITIES = ['OWNER', 'ALL_AUTHORIZED_USERS'] as const;
export const DEFAULT_REQUIREMENT_NOTE_VISIBILITY = 'OWNER';

export const TRAINER_MAPPING_STATUSES = ['SELECTED', 'REVIEWING', 'APPROVED', 'REJECTED', 'WAITING'] as const;

export const SOURCING_STATES = { DRAFT: 'DRAFT_AWAITING_CONFIRMATION', SOURCING: 'SOURCING_MANAGED', FULFILLED: 'FULFILLED' } as const;

/** Requirement fields that are money: budgets follow the budget rule, `trainerBudget` the trainer-rate rule. */
export const REQUIREMENT_BUDGET_FIELDS = ['requirementBudget', 'commercialValue', 'costPerUnit'] as const;
export const REQUIREMENT_TRAINER_BUDGET_FIELDS = ['trainerBudget'] as const;

export const REQUIREMENT_LIST_MAX_PAGE_SIZE = 100;
