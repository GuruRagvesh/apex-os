import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Lead, OwnershipTransferRequest } from "@apex/sales-crm-shared";

/** A lead as the adapter produces it for an owner who may edit it. */
export function makeLead(over: Partial<Lead> = {}): Lead {
  return {
    id: "l1",
    leadOwner: "u1",
    leadOwnerName: "Omar Owner",
    company: "Acme Corp",
    poc: "Asha Rao",
    designation: "CTO",
    email: "asha@acme.test",
    phone: "+919000000001",
    location: "Pune",
    leadStage: "Cold",
    leadSource: "Referral",
    priority: "Medium",
    entryType: "STANDARD",
    createdDate: "2026-11-01T10:00:00.000Z",
    lastActivityDate: "2026-11-02T10:00:00.000Z",
    access: { canViewContact: true, canEdit: true, isFormerOwner: false, isReadOnly: false },
    activities: [],
    followups: [],
    requirements: [],
    deals: [],
    notes: [],
    ...over,
  };
}

export const OWNER_ACTIONS = ["leads.view", "leads.create", "leads.update", "leads.activity.create", "followups.manage", "requirements.manage"];
export const ADMIN_ACTIONS = [...OWNER_ACTIONS, "leads.delete", "leads.reassign", "leads.bulk", "leads.sensitive.edit"];

/** A rejection shaped like the authenticated client's: the server's JSON body plus `status`. */
export const serverError = (status: number, message: string, code?: string) => ({ status, message, ...(code ? { code } : {}) });

export function api() {
  return {
    getAll: jest.fn(),
    getPage: jest.fn(),
    getOne: jest.fn(),
    checkIdentity: jest.fn(async () => ({ duplicate: false })),
    create: jest.fn(),
    update: jest.fn(async () => ({})),
    remove: jest.fn(async () => ({ success: true })),
    reassignOwner: jest.fn(async () => ({})),
    bulkUpdate: jest.fn(async () => ({ updated: 1, skipped: 0 })),
    getEligibleOwners: jest.fn(async () => []),
    changeStage: jest.fn(async () => ({})),
    addActivity: jest.fn(async () => ({})),
    updateActivity: jest.fn(async () => ({})),
    deleteActivity: jest.fn(async () => ({})),
    logCall: jest.fn(async () => ({})),
    addNote: jest.fn(async () => ({})),
    getColumns: jest.fn(async () => ({ columns: [] })),
    saveColumns: jest.fn(async () => ({})),
    addFollowup: jest.fn(async () => ({})),
    addRequirement: jest.fn(async () => ({})),
    addDeal: jest.fn(async () => ({})),
  };
}

// ── WP-11b helpers ─────────────────────────────────────────────────────────

/** Renders inside a fresh QueryClient (no retries, so a rejected request settles at once). */
export function renderWithQuery(ui: ReactElement, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const view = render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return { ...view, client, rerenderWithQuery: (next: ReactElement) => view.rerender(<QueryClientProvider client={client}>{next}</QueryClientProvider>) };
}

export function followupsApi() {
  return {
    list: jest.fn(async () => [] as any[]),
    create: jest.fn(async () => ({})),
    update: jest.fn(async () => ({})),
    remove: jest.fn(async () => ({ success: true })),
    complete: jest.fn(async () => ({})),
    updateById: jest.fn(async () => ({})),
  };
}

export function ownershipApi() {
  return {
    createRequest: jest.fn(async () => ({}) as any),
    list: jest.fn(async () => [] as OwnershipTransferRequest[]),
    approve: jest.fn(async () => ({}) as any),
    reject: jest.fn(async () => ({}) as any),
  };
}

/** A follow-up row as GET /leads/:id/followups returns it. */
export function followupRow(over: Record<string, unknown> = {}) {
  return {
    id: "f1", leadId: "l1", type: "Call", nextAction: "Ring back", note: "", status: "Pending",
    dueAt: "2099-01-05T04:30:00.000Z", followupDate: "2099-01-05", followupTime: "10:00",
    isOverdue: false, completedAt: null, createdBy: { id: "u1", name: "Omar Owner" }, ...over,
  };
}

/** An ownership request as GET /ownership-requests returns it. */
export function makeRequest(over: Partial<OwnershipTransferRequest> = {}): OwnershipTransferRequest {
  return {
    id: "r1", leadId: "l1", lead: { id: "l1", company: "Acme Corp", leadStage: "Cold" },
    requestedById: "u1", requestedBy: { id: "u1", name: "Omar Owner" },
    fromOwnerId: "u1", fromOwner: { id: "u1", name: "Omar Owner" },
    toOwnerId: "u2", toOwner: { id: "u2", name: "Tara Target" },
    reason: "Moving accounts", status: "PENDING", crossDepartment: false,
    createdAt: "2026-11-04T10:00:00.000Z", completedAt: null,
    approvals: [{ id: "ap1", approverId: "mgr1", approver: { id: "mgr1", name: "Maya Manager" }, departmentId: "d1", department: { id: "d1", name: "Sales" }, decision: "PENDING", comment: null, decidedAt: null }],
    ...over,
  };
}

export const MANAGER_ACTIONS = ["leads.view", "leads.reassign", "leads.bulk", "leads.owner.approve"];
export const REQUESTER_ACTIONS = [...OWNER_ACTIONS, "leads.reassign"];
