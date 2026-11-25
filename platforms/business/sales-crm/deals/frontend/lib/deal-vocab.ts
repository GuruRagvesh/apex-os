import type { DealPaymentStatus, DealStage, DealStatus } from "@apex/sales-crm-shared";

/** The source CRM's deal vocabularies; the server accepts exactly these and answers 400 otherwise. */
export const DEAL_STAGES: readonly DealStage[] = ["Proposal Sent", "Negotiation", "Confirmed", "Payment Pending", "Won", "Lost", "Closed", "Cancelled"];
export const DEAL_PAYMENT_STATUSES: readonly DealPaymentStatus[] = ["Pending", "Partial", "Paid"];
export const DEAL_STATUSES: readonly DealStatus[] = ["Active", "Closed"];

export type DealTone = "success" | "danger" | "warning" | "neutral";

/** Text is always shown with the chip; the tone only adds emphasis. */
export function stageTone(stage: string): DealTone {
  if (stage === "Won") return "success";
  if (stage === "Lost" || stage === "Cancelled") return "danger";
  if (stage === "Payment Pending" || stage === "Confirmed") return "warning";
  return "neutral";
}

/** The amount as typed: at most two decimals, never negative. Returns an error message, or "" when valid. */
export function amountError(text: string): string {
  const trimmed = text.trim();
  if (trimmed === "") return "Enter an amount";
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return "Use a number of at most two decimals, for example 1500.50";
  if (Number(trimmed) > 9_999_999_999_999.99) return "That amount is too large";
  return "";
}

const INR = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Deal amounts always show two decimals, as the column holds them (for example ₹1,50,000.00). */
export function formatDealAmount(value: number): string {
  return INR.format(value);
}

/** `YYYY-MM-DD` of an ISO instant, for a date input; empty when there is none. */
export function dateInputValue(iso: string | null | undefined): string {
  return iso ? iso.slice(0, 10) : "";
}
