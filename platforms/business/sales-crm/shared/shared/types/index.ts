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
}

/** What the server says the signed-in person may do with this lead (WP-09). The browser never computes this itself. */
export interface LeadAccess {
  canViewContact: boolean;
  canEdit: boolean;
  isFormerOwner: boolean;
  isReadOnly: boolean;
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
}

export type OwnershipRequestStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface OwnershipApproval {
  id: string;
  approverId: string;
  approver?: { id: string; name: string } | null;
  departmentId: string;
  department?: { id: string; name: string } | null;
  decision: OwnershipRequestStatus;
  comment?: string | null;
  decidedAt?: string | null;
}

/** An ownership-transfer request as the server returns it (WP-11a). Legacy migration columns are already removed. */
export interface OwnershipTransferRequest {
  id: string;
  leadId: string;
  lead?: { id: string; company: string; leadStage?: string } | null;
  leadArchived?: boolean;
  requestedById: string | null;
  requestedBy?: { id: string; name: string } | null;
  fromOwnerId: string | null;
  fromOwner?: { id: string; name: string } | null;
  toOwnerId: string | null;
  toOwner?: { id: string; name: string } | null;
  reason: string;
  status: OwnershipRequestStatus;
  crossDepartment: boolean;
  createdAt: string;
  completedAt?: string | null;
  approvals: OwnershipApproval[];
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
