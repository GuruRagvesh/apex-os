// Sales CRM — Requirements and Sourcing: response and request shapes (WP-12).
//
// These mirror the `/api/sales-crm/requirements` routes. Money fields arrive as strings and are `null` when the
// server hid them from this person: the screens write "Hidden" and never decide visibility themselves. `access`
// carries the server's answers to "may this person do X to this requirement", so no screen reads a role.

import type { CrmPage, CrmPerson } from './clients-trainers';

export type RequirementTrainerStatus = 'SELECTED' | 'REVIEWING' | 'APPROVED' | 'REJECTED' | 'WAITING';
export type RequirementQueueView = 'all' | 'unsourced' | 'review' | 'approved' | 'delayed' | 'legacy';
export type RequirementDocumentCategory = 'CLIENT_PO' | 'TRAINER_PO' | 'CLIENT_INVOICE' | 'TRAINER_INVOICE' | 'EMPANELMENT_DOCUMENT' | 'OTHER';

export interface RequirementAccess {
  canEdit: boolean;
  canMutateBudget: boolean;
  canContribute: boolean;
  canSource: boolean;
  canDeliver: boolean;
}

export interface RequirementRecord {
  id: string;
  code: string | null;
  title: string;
  details: string | null;
  priority: string;
  status: string;
  timeline: string | null;
  origin: string;
  sourcingState: string;
  category: string | null;
  technologies: string[];
  deliveryMode: string | null;
  location: string | null;
  batchSize: number | null;
  numberOfBatches: number | null;
  costMode: string | null;
  trainingDuration: string | null;
  customTrainingCategory: string | null;
  trainingStartDate: string | null;
  trainingEndDate: string | null;
  /** `null` when hidden from this person. */
  requirementBudget: string | null;
  commercialValue: string | null;
  costPerUnit: string | null;
  /** `null` when hidden (the trainer-rate rule, not the budget rule). */
  trainerBudget: string | null;
  lead: { id: string; company: string | null } | null;
  client: { id: string; companyName: string } | null;
  poc: { id: string; firstName: string; lastName: string; email: string | null; phone: string | null; designation: string | null } | null;
  owner: CrmPerson | null;
  sourcingLead: CrmPerson | null;
  createdBy: CrmPerson | null;
  transferredAt: string | null;
  createdAt: string;
  /** The version token: send it back as `expectedUpdatedAt` when saving. */
  updatedAt: string;
  access?: RequirementAccess;
}

export interface RequirementTrainerCounts {
  selected: number;
  reviewing: number;
  approved: number;
  rejected: number;
}

export interface RequirementQueueItem extends RequirementRecord {
  trainerCounts: RequirementTrainerCounts;
  sourcingStatus: 'Unsourced' | 'Under review' | 'Approved';
  isDelayed: boolean;
  hasClientPo: boolean;
}

export interface RequirementQueuePage extends CrmPage<RequirementQueueItem> {
  view: RequirementQueueView;
  summary: {
    unsourcedRequirements: number;
    profilesUnderReview: number;
    approvedProfiles: number;
    delayedRequirements: number;
  };
}

export interface RequirementActivity {
  id: string;
  activityType: string;
  comment: string;
  occurredAt: string;
  createdBy: CrmPerson | null;
}

export interface RequirementNote {
  id: string;
  body: string;
  category: string | null;
  isPinned: boolean;
  visibility: 'OWNER' | 'ALL_AUTHORIZED_USERS';
  createdAt: string;
  createdBy: CrmPerson | null;
}

export interface RequirementTrainerMapping {
  id: string;
  trainerId?: string;
  status: RequirementTrainerStatus;
  rejectionReason: string | null;
  reviewedAt: string | null;
  /** `null` when the server hid the rate from this person. */
  proposedRate: string | null;
  approvedRate: string | null;
  trainer: { id: string; firstName: string; lastName: string; technologies: string[]; availability: string };
}

export interface RequirementDocument {
  id: string;
  category: RequirementDocumentCategory | string;
  status: string;
  version: number;
  createdAt: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  /** A link to a document stored elsewhere, or a file stored by Apex. A stored file's address is never sent. */
  storageKind: 'EXTERNAL_LINK' | 'STORED_FILE';
  /** The link target for a link; always `null` for a stored file (it is read through the content route). */
  url: string | null;
  /** The server's answer to "may this person read this file now" (stored files in a category they may see). */
  canDownload: boolean;
}

export interface UploadRequirementDocumentInput {
  category: RequirementDocumentCategory;
  file: File;
  /** One value per chosen file and category: a retried upload is one document. */
  uploadRequestId?: string;
}

export interface RequirementDetail extends RequirementRecord {
  activities: RequirementActivity[];
  notes: RequirementNote[];
  trainers: RequirementTrainerMapping[];
  documents: RequirementDocument[];
}

export interface RequirementMatch {
  rank: number;
  matchScore: number;
  matchPercent: number;
  matchedTechnologies: string[];
  missingTechnologies: string[];
  rating: number | null;
  experienceYears: number | null;
  previouslyEmpaneledForClient: boolean;
  mappingStatus: RequirementTrainerStatus | null;
  trainer: { id: string; firstName: string; lastName: string; technologies: string[]; availability: string; location: string | null; dailyRate: string | null; canViewRate: boolean };
}

/** One person who may be named the fulfilment (sourcing) owner of a requirement. Nothing else about them is exposed. */
export interface SourcingOwnerOption {
  id: string;
  name: string;
  department: string | null;
}

export interface RequirementListOptions {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: string;
  clientId?: string;
  view?: RequirementQueueView;
}

export interface RequirementFields {
  title: string;
  details?: string;
  priority?: string;
  status?: string;
  timeline?: string;
  category?: string;
  technologies?: string[];
  deliveryMode?: string;
  location?: string;
  batchSize?: number;
  requirementBudget?: number;
  trainerBudget?: number;
  commercialValue?: number;
  trainingStartDate?: string;
  trainingEndDate?: string;
  numberOfBatches?: number;
  costMode?: string;
  costPerUnit?: number;
  trainingDuration?: number;
  customTrainingCategory?: string;
  sourcingLeadId?: string;
}

/** A requirement added from a lead. The contact is optional: the lead's client may have none. */
export interface LeadRequirementInput extends RequirementFields {
  clientId: string;
  pocId?: string;
}

export interface CreateRequirementInput extends RequirementFields {
  clientId: string;
  pocId: string;
  /** One value per opened form: a retried save is one requirement. */
  creationRequestId?: string;
}

/** Every field optional, but `expectedUpdatedAt` (the `updatedAt` the editor loaded) is required (stale-edit guard). */
export type UpdateRequirementInput = Partial<RequirementFields> & { clientId?: string; pocId?: string; expectedUpdatedAt: string };

export interface ReviewTrainerInput {
  status: 'APPROVED' | 'REJECTED' | 'REVIEWING';
  approvedRate?: number;
  rejectionReason?: string;
  /** Required to approve: the mapping that was approved when the reviewer loaded the page, or `null` when none was. */
  expectedApprovedMappingId?: string | null;
}
