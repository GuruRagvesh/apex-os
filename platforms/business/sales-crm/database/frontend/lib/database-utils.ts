import type { DatabaseLinkedResponse, DatabaseLinkedSummary } from "@apex/sales-crm-shared/api";
import { formatDate, formatMoney } from "@apex/sales-crm-shared/lib/crm-format";
import { CollectionType, DatabaseRecord, DuplicateResult } from "./database-schema";

const normalizeStr = (str: unknown) => {
  if (!str) return "";
  return String(str).toLowerCase().trim();
};

const normalizePhone = (phone: unknown) => {
  if (!phone) return "";
  return String(phone).replace(/[\s\+\-\(\)\[\]]/g, "");
};

// Check for duplicates
export const checkDuplicate = (
  collection: CollectionType,
  record: DatabaseRecord,
  allRecords: DatabaseRecord[]
): DuplicateResult[] => {
  const duplicates: DuplicateResult[] = [];

  for (const r of allRecords) {
    // skip self
    if (record.id && r.id === record.id) continue;
    // skip archived
    if (r.archived === "Yes") continue;

    const reasons: string[] = [];

    if (collection === "Clients") {
      if (normalizeStr(record.company_name) && normalizeStr(record.company_name) === normalizeStr(r.company_name)) reasons.push("company_name");
      if (normalizeStr(record.gst) && normalizeStr(record.gst) === normalizeStr(r.gst)) reasons.push("gst");
    } else if (collection === "Trainers") {
      if (normalizeStr(record.email) && normalizeStr(record.email) === normalizeStr(r.email)) reasons.push("email");
      if (normalizePhone(record.phone) && normalizePhone(record.phone) === normalizePhone(r.phone)) reasons.push("phone");
      if (normalizeStr(record.linkedin) && normalizeStr(record.linkedin) === normalizeStr(r.linkedin)) reasons.push("linkedin");
    } else if (collection === "Vendors") {
      if (normalizeStr(record.company_name) && normalizeStr(record.company_name) === normalizeStr(r.company_name)) reasons.push("company_name");
      if (normalizeStr(record.email) && normalizeStr(record.email) === normalizeStr(r.email)) reasons.push("email");
      if (normalizeStr(record.gst) && normalizeStr(record.gst) === normalizeStr(r.gst)) reasons.push("gst");
    } else if (collection === "Service Lines" || collection === "Service Database") {
      if (normalizeStr(record.name) && normalizeStr(record.name) === normalizeStr(r.name)) reasons.push("name");
    } else if (collection === "Leads Master") {
      if (normalizeStr(record.email) && normalizeStr(record.email) === normalizeStr(r.email)) reasons.push("email");
      if (normalizePhone(record.phone) && normalizePhone(record.phone) === normalizePhone(r.phone)) reasons.push("phone");
      if (normalizeStr(record.company_name) && normalizeStr(record.company_name) === normalizeStr(r.company_name)) reasons.push("company_name");
      if (normalizeStr(record.linkedin) && normalizeStr(record.linkedin) === normalizeStr(r.linkedin)) reasons.push("linkedin");
    }

    if (reasons.length > 0) {
      duplicates.push({ record: r, reasons });
    }
  }

  return duplicates;
};

/** Records shown by default (the Active view); archived ones are reached through the Archived toggle. Tab badges and table headings both use this. */
export const activeRecordCount = (records: ReadonlyArray<DatabaseRecord> | undefined): number => (records ?? []).filter((record) => record.archived !== "Yes").length;

/** What the Linked Data cell needs for one row. */
export interface LinkedDataView {
  /** Whether the CRM relates this collection to other records at all. */
  supported: boolean;
  permitted: DatabaseLinkedResponse["permitted"];
  summary: DatabaseLinkedSummary | undefined;
}

const plural = (count: number, one: string) => `${count} ${count === 1 ? one : `${one}s`}`;
const positive = (value: number | null | undefined): value is number => typeof value === "number" && value > 0;

/**
 * The readable Linked Data text, built only from what the server returned. Nothing is invented: no linked record is
 * "No linked records", a count the person may not see is simply left out, and a deal amount appears only when the server sent one.
 */
export const linkedDataText = (collection: CollectionType, view: LinkedDataView | null): string => {
  if (!view) return "–";
  if (!view.supported) return "No linked records";
  const s = view.summary;
  const parts: string[] = [];
  if (collection === "Clients") {
    if (positive(s?.linkedLeadsCount)) parts.push(plural(s.linkedLeadsCount, "lead"));
    if (positive(s?.linkedDealsCount)) {
      const value = s.permittedDealValue;
      parts.push(plural(s.linkedDealsCount, "deal") + (value !== null && value !== undefined ? ` (${formatMoney(value)})` : ""));
    }
    if (positive(s?.linkedRequirementsCount)) parts.push(plural(s.linkedRequirementsCount, "requirement"));
  } else {
    if (positive(s?.linkedRequirementsCount)) parts.push(plural(s.linkedRequirementsCount, "requirement"));
    if (positive(s?.linkedClientsCount)) parts.push(plural(s.linkedClientsCount, "client"));
  }
  if (parts.length === 0) {
    const anyVisible = collection === "Clients" ? view.permitted.leads || view.permitted.deals || view.permitted.requirements : view.permitted.requirements || view.permitted.clients;
    return anyVisible ? "No linked records" : "–";
  }
  if (s?.latestLinkedActivityAt) parts.push(`Last activity ${formatDate(s.latestLinkedActivityAt)}`);
  return parts.join(" · ");
};
