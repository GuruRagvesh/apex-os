// Sales CRM — Shared TypeScript types
// Ported from intern SalesCRM Phase 1 source (src/types/index.ts).

export enum Role {
  SUPERADMIN = "SUPERADMIN",
  ADMIN = "ADMIN",
  MANAGER = "MANAGER",
  TL = "TL",
  EMPLOYEE = "EMPLOYEE",
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  avatarUrl?: string;
  /** The person's business position from Apex identity. Never derived from CRM access. */
  designation?: string | null;
  /** The Apex-resolved position (server `position`): what the shell shows. null = Apex has none. */
  position?: string | null;
}

export interface ColumnConfig {
  id: string;
  label: string;
  visible: boolean;
  isCustom?: boolean;
  type?: "text" | "number" | "date" | "select";
  options?: string[];
}

export interface NavItem {
  label: string;
  href: string;
  icon: string;
  description?: string;
}

export interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
}

export type LeadStage =
  | "Created"
  | "Cold"
  | "Level 0"
  | "Level 0(A)"
  | "Level 1"
  | "Level 1(A)"
  | "Level 2"
  | "Level 3"
  | "Level 3(A)"
  | "Level 4"
  | "Level 4(A)"
  | "Level 4(B)"
  | "Level 5"
  | "Level 6"
  | "Closed"
  | "Invalid"
  | "Hold";

export interface Activity {
  id: string;
  dateTime: string;
  activityType: string;
  comment: string;
  stage: LeadStage;
  createdBy: string;
  previousStage?: LeadStage;
  message?: string;
  followupDate?: string;
  followupTime?: string;
  followupNote?: string;
  stageDetails?: Record<string, string>;
  /** Set by the activity form when the person moved the Date & time picker (zoned ISO); sent to the server as `occurredAt`. */
  occurredAt?: string;
}

/** What the server says the signed-in person may do with this lead (WP-09). The browser never computes this itself. */
export interface LeadAccess {
  canViewContact: boolean;
  canEdit: boolean;
  isFormerOwner: boolean;
  isReadOnly: boolean;
  /** The lead is visible only through the shared directory: outside the viewer's own scope, so read-only and without its commercial children. */
  isSharedOnly?: boolean;
  /**
   * Operation-specific capabilities from the server (shared-lead collaboration): the lead is in the viewer's operational scope
   * and the viewer holds the operation's action. They never imply canEdit: stage, core fields, owner and archive stay with
   * canEdit / canChangeStage. The server re-checks every request.
   */
  canChangeStage?: boolean;
  canAddActivity?: boolean;
  canManageFollowups?: boolean;
  canAddRequirement?: boolean;
}

export interface LeadNote {
  id: string;
  body: string;
  createdAt: string;
  createdBy?: string;
}

export interface DuplicateWarning {
  type: "EMAIL" | "COMPANY_CONTACT";
  count: number;
}

export interface FollowUp {
  id: string;
  /** Authoritative due instant (ISO). The date/time strings below are kept for older screens. */
  dueAt?: string;
  isOverdue?: boolean;
  followupDate: string;
  followupTime: string;
  followupType: string;
  status: "Pending" | "Completed" | "Overdue";
  nextAction: string;
  comment: string;
  nextFollowupDate?: string;
  nextFollowupTime?: string;
  message?: string;
  /** When it was completed (server), if it was. */
  completedAt?: string;
  /** Who scheduled it (display name). */
  createdByName?: string;
  voiceNote?: {
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    durationSeconds: number | null;
  } | null;
}

export interface Requirement {
  id: string;
  title: string;
  details: string;
  priority: "High" | "Medium" | "Low";
  status: "New Requirement" | "In Discussion" | "Fulfillment" | "Proposal" | "Deal";
  timeline: string;
  fulfillmentOwner?: string;
}

export interface Deal {
  id: string;
  stage: "Proposal Sent" | "Negotiation" | "Confirmed" | "Payment Pending" | "Won" | "Lost" | "Closed" | "Cancelled";
  /** `null` when the server hides the amount (no `deals.amount.view`, and not the lead owner). */
  value: number | null;
  paymentStatus: "Pending" | "Partial" | "Paid";
  status: "Active" | "Closed";
}

export interface Lead {
  id: string;
  leadOwner: string;
  company: string;
  poc: string;
  designation: string;
  email: string;
  phone: string;
  location: string;
  linkedin?: string;
  website?: string;
  leadStage: LeadStage;
  leadSource: string;
  priority: "High" | "Medium" | "Low";

  headquarters?: string;
  department?: string;
  companySize?: string;
  industry?: string;
  serviceInterest?: string;
  technologies?: string[];
  groupOwner?: string;
  initialNotes?: string;

  createdDate?: string;
  lastActivityDate?: string;
  leadScore?: number;
  tags?: string[];
  customFields?: Record<string, string>;

  gender?: string;
  age?: number;
  customerSegment?: string;
  alternateNumber?: string;
  partnerName?: string;
  qualificationResult?: string;
  nextFollowUpDate?: string;
  branch?: string;
  incomeRange?: string;
  companyId?: string;

  /** Owner display name from the server (the owner relation), when sent. */
  leadOwnerName?: string;
  entryType?: "STANDARD" | "LINKEDIN";
  nextFollowUpAt?: string;
  /** Server-computed rights for the signed-in person; absent only on mock data. */
  access?: LeadAccess;
  notes?: LeadNote[];
  /** Present only on the response to a create that matched existing leads. */
  duplicateWarnings?: DuplicateWarning[];

  activities: Activity[];
  followups: FollowUp[];
  requirements: Requirement[];
  deals: Deal[];
}

export interface CompanyMaster {
  id: string;
  displayName: string;
  normalizedName: string;
  legalName?: string;
  domain?: string;
  normalizedDomain?: string;
  city?: string;
  countryCode?: string;
  source: "manual" | "clearbit" | "migrated" | "import";
  sourceReference?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
  isActive: boolean;
}

export interface CompanyAlias {
  id: string;
  companyId: string;
  alias: string;
  normalizedAlias: string;
  createdBy?: string;
  createdAt: string;
}

export interface ExternalCompanySuggestion {
  name: string;
  domain: string;
  source: "clearbit";
}
