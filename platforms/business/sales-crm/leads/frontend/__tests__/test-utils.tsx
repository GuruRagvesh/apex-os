import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Lead } from "@apex/sales-crm-shared";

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
    access: { canViewContact: true, canEdit: true, isFormerOwner: false, isReadOnly: false, canChangeStage: true, canAddActivity: true, canManageFollowups: true, canAddRequirement: true },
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
    getPage: jest.fn(async (_page: number, _options?: Record<string, unknown>) => ({ items: [], total: 0, page: 1, pageSize: 100 })),
    // The Leads KPI summary; rejects by default, so a screen test that does not set it counts the loaded rows (the fallback).
    getSummary: jest.fn(async (_filters?: Record<string, unknown>): Promise<any> => { throw new Error("summary not mocked"); }),
    getOne: jest.fn(),
    checkIdentity: jest.fn(async () => ({ duplicate: false })),
    create: jest.fn(),
    update: jest.fn(async () => ({})),
    remove: jest.fn(async () => ({ success: true })),
    reassignOwner: jest.fn(async () => ({})),
    bulkUpdate: jest.fn(async () => ({ updated: 1, skipped: 0 })),
    getEligibleOwners: jest.fn(async () => []),
    getOwnerFilterOptions: jest.fn(async () => []),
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
    uploadVoiceNote: jest.fn(async () => ({})),
    downloadVoiceNote: jest.fn(async () => new Blob(["voice"], { type: "audio/webm" })),
    removeVoiceNote: jest.fn(async () => ({ success: true })),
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

export const REQUESTER_ACTIONS = [...OWNER_ACTIONS, "leads.reassign"];
