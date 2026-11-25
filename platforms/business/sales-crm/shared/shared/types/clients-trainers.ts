// Sales CRM — Clients and Trainers: response and request shapes (WP-13).
//
// These mirror the committed /api/sales-crm/clients and /api/sales-crm/trainers routes. Money fields arrive as
// strings (database decimals) and are `null` when the server redacted them for this person: the browser shows
// "Hidden" and never decides visibility itself. `access.canEdit` is the server's answer to "may this person edit
// this record", so the screens never read a role.

export interface CrmPerson {
  id: string;
  name: string;
}

export interface CrmPage<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

// ── clients ─────────────────────────────────────────────────────────────────

export interface ClientContactSummary {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  designation: string | null;
}

export interface ClientListItem {
  id: string;
  companyName: string;
  industry: string | null;
  classification: string | null;
  status: string;
  operatingLocations: string[];
  city: string | null;
  empanelledAt: string | null;
  owner: CrmPerson | null;
  primaryContact: ClientContactSummary | null;
  requirementCount: number;
  trainerCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ClientListStats {
  totalClients: number;
  empanelledClients: number;
  repeatClients: number;
  totalRequirements: number;
}

export interface ClientListPage extends CrmPage<ClientListItem> {
  stats: ClientListStats;
}

export interface ClientListOptions {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: string;
  classification?: string;
  ownerId?: string;
  sortBy?: 'companyName' | 'createdAt' | 'empanelledAt';
  sortDirection?: 'asc' | 'desc';
}

/** The light picker row (`GET /clients/options`): no commercial or owner data. */
export interface ClientOption {
  id: string;
  companyName: string;
  status: string;
  primaryContact: { id: string; name: string } | null;
}

export interface ClientContact {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  designation: string | null;
  department: string | null;
  contactType: string | null;
  isPrimary: boolean;
  isDecisionMaker: boolean;
}

export interface ClientRecord {
  id: string;
  companyName: string;
  industry: string | null;
  classification: string | null;
  status: string;
  /** `null` when the server hid it from this person. */
  paymentTerms: string | null;
  website: string | null;
  operatingLocations: string[];
  city: string | null;
  country: string | null;
  gst: string | null;
  clientCode: string | null;
  empanelledAt: string | null;
  /** A decimal string, or `null` when the server hid it from this person. */
  logisticsValue: string | null;
  owner: CrmPerson | null;
  ownerId: string | null;
  contacts: ClientContact[];
  createdAt: string;
  /** The version token: send it back as `expectedUpdatedAt` when saving. */
  updatedAt: string;
  access?: { canEdit: boolean };
}

export interface ClientActivity {
  id: string;
  activityType: string;
  comment: string;
  occurredAt: string;
  createdBy: CrmPerson | null;
}

export interface ClientNote {
  id: string;
  body: string;
  category: string | null;
  isPinned: boolean;
  visibility: 'OWNER' | 'ALL_AUTHORIZED_USERS';
  createdAt: string;
  createdBy: CrmPerson | null;
}

export interface ClientFollowup {
  id: string;
  type: string;
  nextAction: string;
  comment: string | null;
  dueAt: string;
  status: 'Pending' | 'Completed';
  completedAt: string | null;
  createdBy: CrmPerson | null;
  isOverdue: boolean;
}

export interface ClientTrainerMapping {
  id: string;
  status: string;
  empanelledAt: string | null;
  trainer: { id: string; firstName: string; lastName: string; technologies: string[]; availability: string; dailyRate: string | null; /** Server-decided: may this person see rates? `dailyRate` null + true = not recorded; false = hidden. */ canViewRate: boolean };
}

export interface ClientDetail extends ClientRecord {
  trainers: ClientTrainerMapping[];
  activities: ClientActivity[];
  followups: ClientFollowup[];
  notes: ClientNote[];
}

export interface CreateClientInput {
  companyName: string;
  industry: string;
  classification: string;
  status: string;
  paymentTerms?: string;
  website?: string;
  operatingLocations?: string[];
  empanelledAt?: string;
  logisticsValue?: number;
  pocFullName: string;
  pocDesignation: string;
  pocEmail: string;
  pocPhone?: string;
}

/** Every field optional, but `expectedUpdatedAt` (the `updatedAt` the editor loaded) is required (stale-edit guard). */
export type UpdateClientInput = Partial<CreateClientInput> & { expectedUpdatedAt: string };

export interface ClientActivityInput {
  activityType: 'CALL' | 'EMAIL' | 'MEETING' | 'NOTE';
  comment: string;
  occurredAt?: string;
}

export interface ClientNoteInput {
  body: string;
  category?: string;
  visibility?: 'OWNER' | 'ALL_AUTHORIZED_USERS';
}

export interface ClientFollowupInput {
  type: string;
  nextAction: string;
  comment?: string;
  /** A zoned instant (the date and time entered as India time, converted with an explicit offset). */
  dueAt: string;
}

/** A requirement as a client or trainer page lists it (budgets and rates are never part of it). */
export interface RequirementSummary {
  id: string;
  code: string | null;
  title: string;
  status: string;
  clientId: string | null;
  clientName: string | null;
  ownerId: string | null;
  ownerName: string | null;
  createdAt: string;
}

export interface TrainerRequirementSummary extends RequirementSummary {
  mappingStatus: string;
}

/**
 * What the client page hands to the Requirements slice when a person starts a requirement for a client (WP-12 imports
 * this type; WP-13 passes only ids).
 */
export interface ClientRequirementEntry {
  clientId: string;
  pocId?: string;
}

// ── trainers ────────────────────────────────────────────────────────────────

export type TrainerAvailabilityValue = 'AVAILABLE' | 'ASSIGNED_BUSY' | 'ON_LEAVE';
export type TrainerDocumentCategory = 'RESUME' | 'CONTRACT' | 'CERTIFICATE' | 'IDENTITY' | 'OTHER';

export interface TrainerListItem {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  status: string;
  availability: TrainerAvailabilityValue;
  location: string | null;
  technologies: string[];
  experienceYears: number | null;
  /** A decimal string, or `null` when it is hidden from this person (`canViewRate` false) or not recorded (`canViewRate` true). */
  dailyRate: string | null;
  /** Decided by the server from the person's entitlement and the trainer's owner; never inferred in the browser. */
  canViewRate: boolean;
  owner: CrmPerson | null;
  averageRating: number | null;
  reviewCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TrainerListStats {
  empanelledTrainers: number;
  readyAvailable: number;
  assignedOnRole: number;
  averageRating: number | null;
}

export interface TrainerListPage extends CrmPage<TrainerListItem> {
  stats: TrainerListStats;
}

export interface TrainerListOptions {
  page?: number;
  pageSize?: number;
  search?: string;
  technology?: string;
  availability?: TrainerAvailabilityValue;
  sortBy?: 'name' | 'createdAt' | 'experienceYears';
  sortDirection?: 'asc' | 'desc';
}

/** The light picker row (`GET /trainers/options`): never a rate. */
export interface TrainerOption {
  id: string;
  name: string;
  technologies: string[];
  availability: TrainerAvailabilityValue;
  location: string | null;
}

export interface TrainerRecord {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  status: string;
  trainerCode: string | null;
  availability: TrainerAvailabilityValue;
  location: string | null;
  technologies: string[];
  trainingTopics: string[];
  certifications: string[];
  education: string | null;
  experienceYears: number | null;
  trainingExperienceYears: number | null;
  /** A decimal string, or `null` when it is hidden from this person (`canViewRate` false) or not recorded (`canViewRate` true). */
  dailyRate: string | null;
  /** Decided by the server from the person's entitlement and the trainer's owner; never inferred in the browser. */
  canViewRate: boolean;
  deliveryModes: string[];
  preferredLocations: string[];
  availableFrom: string | null;
  previousClients: string[];
  owner: CrmPerson | null;
  ownerId: string | null;
  createdAt: string;
  /** The version token: send it back as `expectedUpdatedAt` when saving. */
  updatedAt: string;
  access?: { canEdit: boolean };
}

export interface TrainerActivity {
  id: string;
  activityType: string;
  comment: string;
  occurredAt: string;
  createdBy: CrmPerson | null;
}

export interface TrainerFeedback {
  id: string;
  rating: number;
  comment: string | null;
  requirementId: string | null;
  createdAt: string;
  createdBy: CrmPerson | null;
}

export interface TrainerDocument {
  id: string;
  category: TrainerDocumentCategory | string;
  status: string;
  version: number;
  createdAt: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string | null;
}

export interface TrainerClientMapping {
  id: string;
  status: string;
  empanelledAt: string | null;
  client: { id: string; companyName: string };
}

export interface TrainerDetail extends TrainerRecord {
  averageRating: number | null;
  clients: TrainerClientMapping[];
  activities: TrainerActivity[];
  feedback: TrainerFeedback[];
  documents: TrainerDocument[];
  stats: { feedbackCount: number; clientCount: number; activityCount: number; documentCount: number };
}

export interface CreateTrainerInput {
  fullName: string;
  email: string;
  phone?: string;
  location?: string;
  technologies: string[];
  trainingTopics?: string[];
  certifications?: string[];
  education?: string;
  experienceYears?: number;
  trainingExperienceYears?: number;
  dailyRate?: number;
  availability?: TrainerAvailabilityValue;
  deliveryModes?: string[];
  preferredLocations?: string[];
  availableFrom?: string;
  previousClients?: string[];
}

/** Every field optional, but `expectedUpdatedAt` (the `updatedAt` the editor loaded) is required (stale-edit guard). */
export type UpdateTrainerInput = Partial<CreateTrainerInput> & { expectedUpdatedAt: string };

export interface TrainerActivityInput {
  activityType: string;
  comment: string;
  occurredAt?: string;
}

export interface TrainerFeedbackInput {
  rating: number;
  comment?: string;
  requirementId?: string;
}

export interface TrainerDocumentLinkInput {
  category: TrainerDocumentCategory;
  fileName: string;
  url: string;
  mimeType?: string;
  sizeBytes?: number;
}
