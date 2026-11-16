// Sales CRM — Deals types (WP-14). The server owns redaction: `value` is `null` for a person who may not see money.

export type DealStage = "Proposal Sent" | "Negotiation" | "Confirmed" | "Payment Pending" | "Won" | "Lost" | "Closed" | "Cancelled";
export type DealPaymentStatus = "Pending" | "Partial" | "Paid";
export type DealStatus = "Active" | "Closed";

export interface DealLeadSummary {
  id: string;
  company: string | null;
  stage: string | null;
  ownerId: string | null;
  ownerName: string | null;
}

export interface DealRecord {
  id: string;
  leadId: string;
  requirementId: string | null;
  stage: DealStage;
  /** `null` unless the person has `deals.amount.view` or owns the lead. */
  value: number | null;
  paymentStatus: DealPaymentStatus | null;
  status: DealStatus;
  expectedCloseAt: string | null;
  wonAt: string | null;
  lostAt: string | null;
  wonById: string | null;
  createdAt: string;
  /** The version an edit must send back as `expectedUpdatedAt`. */
  updatedAt: string;
  lead: DealLeadSummary;
  access: { canEdit: boolean; canViewMoney: boolean };
}

export interface DealListOptions {
  page?: number;
  pageSize?: number;
  search?: string;
  stage?: string;
  paymentStatus?: string;
  status?: string;
  leadId?: string;
}

export interface DealPage {
  items: DealRecord[];
  total: number;
  page: number;
  pageSize: number;
}

export interface UpdateDealInput {
  stage?: DealStage;
  value?: number;
  paymentStatus?: DealPaymentStatus;
  status?: DealStatus;
  requirementId?: string | null;
  expectedCloseAt?: string | null;
  /** Required: the `updatedAt` of the version the editor loaded. */
  expectedUpdatedAt: string;
}
