// Sales CRM: client journey types. One row carries a client or requirement from lead to payment; no money travels here.

export type JourneyStage = "LEAD" | "FOLLOW_UP" | "REQUIREMENT" | "PROPOSAL" | "OUTCOME" | "DELIVERY" | "PAID";
export type JourneyShow = "active" | "stuck" | "all";

export interface JourneyCell {
  stage: JourneyStage;
  reached: boolean;
  /** `null` when the date was never recorded, or the stage was not reached. */
  enteredAt: string | null;
  days: number | null;
  /** How the deal ended (Won, Lost, Closed, Cancelled). */
  label: string | null;
}

export interface JourneyRow {
  kind: "lead" | "requirement";
  id: string;
  leadId: string | null;
  company: string | null;
  title: string | null;
  owner: { id: string; name: string | null } | null;
  stages: JourneyCell[];
  current: JourneyStage;
  stuck: boolean;
  ended: boolean;
  /** The lead is outside the person's scope, so its lead, follow-up and deal are not sent. */
  partial: boolean;
  project: { id: string; name: string } | null;
}

export interface JourneyPageResult {
  items: JourneyRow[];
  total: number;
  page: number;
  pageSize: number;
  stuck: number;
  limits: { follow_up: number; proposal: number };
  /** False: the person may not see payments, and no row has a PAID stage. */
  showsPayment: boolean;
  truncated: boolean;
}

export interface JourneyDetail extends JourneyRow {
  nextStep: { text: string; dueAt: string | null; overdue: boolean; owner: { id: string; name: string | null } | null } | null;
  timeline: Array<{ kind: "stage" | "activity"; title: string; at: string; note: string | null; by: { id: string; name: string | null } | null }>;
  truncated: boolean;
}

export interface JourneyListOptions { page?: number; pageSize?: number; search?: string; stage?: string; show?: JourneyShow }
