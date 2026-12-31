import type { JourneyStage } from "@apex/sales-crm-shared";
import { formatDate } from "@apex/sales-crm-shared/lib/crm-format";

export const JOURNEY_STAGES: ReadonlyArray<{ key: JourneyStage; label: string }> = [
  { key: "LEAD", label: "Lead" },
  { key: "FOLLOW_UP", label: "Follow-up" },
  { key: "REQUIREMENT", label: "Requirement" },
  { key: "PROPOSAL", label: "Proposal" },
  { key: "OUTCOME", label: "Won/Lost" },
  { key: "DELIVERY", label: "Delivery" },
  { key: "PAID", label: "Paid" },
];

export const stageLabel = (key: string) => JOURNEY_STAGES.find((stage) => stage.key === key)?.label;
/** A date that was never recorded is a dash, never a guess. */
export const dateText = (value: string | null) => (value ? formatDate(value) : "—");
export const daysText = (days: number) => (days === 0 ? "Today" : days === 1 ? "1 day" : `${days} days`);

/** Log entry types come as words ("Call") or codes ("STATUS_CHANGED"). */
export function eventTitle(event: { kind: string; title: string; note: string | null }): string {
  if (event.kind === "stage") return event.title === "OUTCOME" && event.note ? event.note : stageLabel(event.title) ?? event.title;
  return /^[A-Z_]+$/.test(event.title) ? event.title[0] + event.title.slice(1).toLowerCase().replace(/_/g, " ") : event.title;
}
