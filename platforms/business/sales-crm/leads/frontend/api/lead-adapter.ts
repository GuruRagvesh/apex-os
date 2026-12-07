"use client";

// Sales CRM — Leads backend <-> frontend shape adapter.
//
// The server (WP-09) answers with Apex field names plus an `access` object that
// says what the signed-in person may do with each lead. The browser keeps the
// Lead shape the screens already use and fills it from the response. Nothing
// here decides authority: `access` is copied as the server sent it, and
// redacted contact fields (null) become empty strings with
// `access.canViewContact === false` telling the UI to show the protected mask (******).

import { Lead, Activity, FollowUp, Requirement, Deal, LeadStage, LeadAccess, LeadNote } from "@apex/sales-crm-shared";

export function mapBackendActivity(a: any, fallbackStage: LeadStage): Activity {
  return {
    id: a.id,
    dateTime: a.occurredAt,
    activityType: a.activityType,
    comment: a.comment ?? "",
    stage: (a.newStage ?? a.stage ?? a.previousStage ?? fallbackStage) as LeadStage,
    createdBy: a.createdBy?.name ?? a.createdById ?? "",
    previousStage: (a.previousStage ?? undefined) as LeadStage | undefined,
    message: a.message ?? undefined,
    stageDetails: a.stageDetails ?? undefined,
  };
}

export function mapBackendFollowUp(f: any): FollowUp {
  return {
    id: f.id,
    dueAt: f.dueAt ?? undefined,
    isOverdue: Boolean(f.isOverdue),
    followupDate: f.followupDate,
    followupTime: f.followupTime ?? "",
    followupType: f.type,
    status: (f.status === "Pending" && f.isOverdue ? "Overdue" : f.status ?? "Pending") as FollowUp["status"],
    nextAction: f.nextAction ?? f.note ?? "",
    comment: f.note ?? "",
    completedAt: f.completedAt ?? undefined,
    createdByName: f.createdBy?.name ?? undefined,
    voiceNote: f.voiceNote ?? null,
  };
}

export function mapBackendNote(n: any): LeadNote {
  return { id: n.id, body: n.body ?? "", createdAt: n.createdAt, createdBy: n.createdBy?.name ?? n.createdById ?? undefined };
}

export function mapBackendRequirement(r: any): Requirement {
  return {
    id: r.id,
    title: r.title,
    details: r.details ?? "",
    priority: (r.priority ?? "Medium") as Requirement["priority"],
    status: (r.status ?? "New Requirement") as Requirement["status"],
    timeline: r.timeline ?? "",
    fulfillmentOwner: r.owner?.name ?? r.ownerId ?? undefined,
  };
}

const CLOSED_DEAL_STAGES = new Set(["Won", "Lost", "Closed", "Cancelled"]);

export function mapBackendDeal(d: any): Deal {
  return {
    id: d.id,
    stage: d.stage as Deal["stage"],
    value: typeof d.value === "number" ? d.value : null, // the server reads value_next and redacts it (WP-14)
    paymentStatus: (d.paymentStatus ?? "Pending") as Deal["paymentStatus"],
    status: CLOSED_DEAL_STAGES.has(d.stage) ? "Closed" : "Active",
  };
}

function mapAccess(a: any): LeadAccess | undefined {
  if (!a || typeof a !== "object") return undefined;
  return {
    canViewContact: Boolean(a.canViewContact),
    canEdit: Boolean(a.canEdit),
    isFormerOwner: Boolean(a.isFormerOwner),
    isReadOnly: a.isReadOnly !== undefined ? Boolean(a.isReadOnly) : !a.canEdit,
    isSharedOnly: Boolean(a.isSharedOnly),
    // A server that predates the operation capabilities sends none of them: fall back to canEdit (the old, narrower rule).
    canChangeStage: a.canChangeStage !== undefined ? Boolean(a.canChangeStage) : Boolean(a.canEdit),
    canAddActivity: a.canAddActivity !== undefined ? Boolean(a.canAddActivity) : Boolean(a.canEdit),
    canManageFollowups: a.canManageFollowups !== undefined ? Boolean(a.canManageFollowups) : Boolean(a.canEdit),
    canAddRequirement: a.canAddRequirement !== undefined ? Boolean(a.canAddRequirement) : Boolean(a.canEdit),
  };
}

export function mapBackendLead(l: any): Lead {
  const leadStage = (l.leadStage ?? "Created") as LeadStage;
  return {
    id: l.id,
    leadOwner: l.ownerId ?? l.owner?.id ?? "",
    leadOwnerName: l.owner?.name ?? undefined,
    company: l.company,
    poc: l.poc,
    designation: l.designation ?? "",
    // Redacted by the server for people who may not see contact data: null.
    email: l.email ?? "",
    phone: l.phone ?? "",
    location: l.location ?? "",
    linkedin: l.linkedin ?? undefined,
    website: l.website ?? undefined,
    leadStage,
    leadSource: l.leadSource ?? "",
    priority: (l.priority ?? "Medium") as Lead["priority"],
    entryType: l.entryType === "LINKEDIN" ? "LINKEDIN" : "STANDARD",

    headquarters: l.headquarters ?? undefined,
    department: l.department ?? undefined,
    companySize: l.companySize ?? undefined,
    industry: l.industry ?? undefined,
    serviceInterest: l.serviceInterest ?? undefined,
    technologies: Array.isArray(l.technologies) ? l.technologies : undefined,
    groupOwner: l.groupOwner ?? undefined,
    initialNotes: l.initialNotes ?? undefined,

    createdDate: l.createdAt,
    lastActivityDate: l.lastActivityDate ?? undefined,
    nextFollowUpAt: l.nextFollowUpAt ?? undefined,
    nextFollowUpDate: l.nextFollowUpAt ? String(l.nextFollowUpAt).slice(0, 10) : undefined,
    leadScore: l.score ?? undefined,
    tags: Array.isArray(l.tags) ? l.tags : undefined,
    customFields: l.customFields ?? undefined,

    gender: l.gender ?? undefined,
    age: l.age ?? undefined,
    customerSegment: l.customerSegment ?? undefined,
    alternateNumber: l.alternatePhone ?? undefined,
    partnerName: l.partnerName ?? undefined,
    qualificationResult: l.qualificationResult ?? undefined,
    branch: l.branch ?? undefined,
    incomeRange: l.incomeRange ?? undefined,
    companyId: l.companyId ?? undefined,

    access: mapAccess(l.access),
    duplicateWarnings: Array.isArray(l.duplicateWarnings) ? l.duplicateWarnings : undefined,
    notes: Array.isArray(l.notes) ? l.notes.map(mapBackendNote) : undefined,

    activities: Array.isArray(l.activities) ? l.activities.map((a: any) => mapBackendActivity(a, leadStage)) : [],
    followups: Array.isArray(l.followups) ? l.followups.map(mapBackendFollowUp) : [],
    requirements: Array.isArray(l.requirements) ? l.requirements.map(mapBackendRequirement) : [],
    deals: Array.isArray(l.deals) ? l.deals.map(mapBackendDeal) : [],
  };
}

/**
 * The create body. Only fields the server's create DTO accepts are sent (it
 * rejects unknown properties). The owner defaults to the signed-in person on
 * the server; only an Admin may name another (`ownerId`).
 */
export function buildCreatePayload(lead: Lead, options: { ownerId?: string } = {}) {
  const text = (v?: string) => (v && v.trim() ? v.trim() : undefined);
  return {
    company: lead.company,
    companyId: lead.companyId || undefined,
    poc: lead.poc,
    email: text(lead.email),
    phone: text(lead.phone),
    alternatePhone: text(lead.alternateNumber),
    designation: text(lead.designation),
    location: text(lead.location),
    linkedin: text(lead.linkedin),
    website: text(lead.website),
    leadStage: lead.leadStage,
    leadSource: text(lead.leadSource),
    priority: lead.priority,
    entryType: lead.entryType === "LINKEDIN" ? "LINKEDIN" : undefined,
    ownerId: options.ownerId || undefined,
    headquarters: text(lead.headquarters),
    department: text(lead.department),
    companySize: text(lead.companySize),
    industry: text(lead.industry),
    serviceInterest: text(lead.serviceInterest),
    technologies: lead.technologies?.length ? lead.technologies : undefined,
    groupOwner: text(lead.groupOwner),
    initialNotes: text(lead.initialNotes),
    tags: lead.tags?.length ? lead.tags : undefined,
    customFields: lead.customFields && Object.keys(lead.customFields).length ? lead.customFields : undefined,
    gender: text(lead.gender),
    age: lead.age ?? undefined,
    customerSegment: text(lead.customerSegment),
    partnerName: text(lead.partnerName),
    qualificationResult: text(lead.qualificationResult),
    branch: text(lead.branch),
    incomeRange: text(lead.incomeRange),
  };
}

/** Frontend field -> server field, for the lead update (PATCH) body. Stage and owner have their own routes. */
const UPDATE_FIELD_MAP: Array<[keyof Lead, string]> = [
  ["company", "company"], ["poc", "poc"], ["designation", "designation"], ["email", "email"], ["phone", "phone"],
  ["alternateNumber", "alternatePhone"], ["location", "location"], ["linkedin", "linkedin"], ["website", "website"],
  ["headquarters", "headquarters"], ["department", "department"], ["companySize", "companySize"], ["industry", "industry"],
  ["serviceInterest", "serviceInterest"], ["technologies", "technologies"], ["groupOwner", "groupOwner"], ["initialNotes", "initialNotes"],
  ["leadScore", "score"], ["tags", "tags"], ["customFields", "customFields"], ["gender", "gender"], ["age", "age"],
  ["customerSegment", "customerSegment"], ["partnerName", "partnerName"], ["qualificationResult", "qualificationResult"],
  ["branch", "branch"], ["incomeRange", "incomeRange"], ["leadSource", "leadSource"], ["priority", "priority"],
];

/** Only the fields that changed, with blanks sent as null so the server clears them. Empty when nothing changed. */
export function buildUpdatePayload(previous: Lead, next: Lead): Record<string, unknown> {
  const changed: Record<string, unknown> = {};
  for (const [key, serverKey] of UPDATE_FIELD_MAP) {
    if (JSON.stringify(previous[key] ?? null) === JSON.stringify(next[key] ?? null)) continue;
    const value = next[key];
    changed[serverKey] = value === "" || value === undefined ? null : value;
  }
  return changed;
}
