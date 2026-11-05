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
