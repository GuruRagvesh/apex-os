import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ClientDetail, ClientListItem, ClientListPage } from "@apex/sales-crm-shared";

export const T0 = "2026-11-05T10:00:00.000Z";

export const VIEWER_ACTIONS = ["crm.workspace.open", "clients.view", "trainers.view"];
export const SALES_ACTIONS = ["crm.workspace.open", "clients.view", "clients.manage", "leads.activity.create", "followups.manage", "trainers.view"];

/** A rejection shaped like the authenticated client's: the server's JSON body plus `status`. */
export const serverError = (status: number, message: string, extra: Record<string, unknown> = {}) => ({ status, message, ...extra });

export function clientApi() {
  return {
    list: jest.fn(),
    options: jest.fn(async () => []),
    get: jest.fn(),
    contacts: jest.fn(async () => []),
    requirements: jest.fn(async () => ({ items: [], total: 0, page: 1, pageSize: 5 })),
    create: jest.fn(),
    update: jest.fn(),
    addActivity: jest.fn(),
    addNote: jest.fn(),
    addFollowup: jest.fn(),
    completeFollowup: jest.fn(),
  };
}

export function makeListItem(over: Partial<ClientListItem> = {}): ClientListItem {
  return {
    id: "c1", companyName: "Acme Corp", industry: "IT Services", classification: "Enterprise", status: "Active", operatingLocations: ["Pune", "Mumbai", "Delhi"], city: "Pune",
    empanelledAt: "2026-01-01T00:00:00.000Z", owner: { id: "u1", name: "Omar Owner" }, primaryContact: { id: "k1", firstName: "Asha", lastName: "Rao", email: "asha@acme.test", phone: "+919000000001", designation: "Head of L&D" },
    requirementCount: 2, trainerCount: 1, createdAt: T0, updatedAt: T0, ...over,
  };
}

export function makeListPage(items: ClientListItem[] = [makeListItem()], over: Partial<ClientListPage> = {}): ClientListPage {
  return { items, total: items.length, page: 1, pageSize: 25, stats: { totalClients: items.length, empanelledClients: 1, repeatClients: 1, totalRequirements: 4 }, ...over };
}

export function makeDetail(over: Partial<ClientDetail> = {}): ClientDetail {
  return {
    id: "c1", companyName: "Acme Corp", industry: "IT Services", classification: "Enterprise", status: "Active", paymentTerms: "Net 30", website: "https://acme.test",
    operatingLocations: ["Pune", "Mumbai"], city: "Pune", country: "India", gst: null, clientCode: "CL-001", empanelledAt: "2026-01-01T00:00:00.000Z", logisticsValue: "12500.00",
    owner: { id: "u1", name: "Omar Owner" }, ownerId: "u1",
    contacts: [{ id: "k1", firstName: "Asha", lastName: "Rao", email: "asha@acme.test", phone: "+919000000001", designation: "Head of L&D", department: null, contactType: null, isPrimary: true, isDecisionMaker: true }],
    createdAt: T0, updatedAt: T0, access: { canEdit: true },
    trainers: [{ id: "m1", status: "ACTIVE", empanelledAt: null, trainer: { id: "t1", firstName: "Ravi", lastName: "Kumar", technologies: ["Java"], availability: "AVAILABLE", dailyRate: "15000.00", canViewRate: true } }],
    activities: [{ id: "a1", activityType: "CALL", comment: "Discussed renewal", occurredAt: T0, createdBy: { id: "u1", name: "Omar Owner" } }],
    followups: [
      { id: "f1", type: "Call", nextAction: "Send proposal", comment: null, dueAt: "2099-01-01T10:00:00.000Z", status: "Pending", completedAt: null, createdBy: { id: "u1", name: "Omar Owner" }, isOverdue: false },
      { id: "f2", type: "Email", nextAction: "Late reply", comment: "chase", dueAt: "2020-01-01T10:00:00.000Z", status: "Pending", completedAt: null, createdBy: { id: "u1", name: "Omar Owner" }, isOverdue: true },
      { id: "f3", type: "Meeting", nextAction: "Kick-off", comment: null, dueAt: "2020-02-01T10:00:00.000Z", status: "Completed", completedAt: "2020-02-01T11:00:00.000Z", createdBy: null, isOverdue: false },
    ],
    notes: [
      { id: "n1", body: "Prefers email", category: "Preferences", isPinned: false, visibility: "ALL_AUTHORIZED_USERS", createdAt: T0, createdBy: { id: "u1", name: "Omar Owner" } },
      { id: "n2", body: "My private thought", category: null, isPinned: false, visibility: "OWNER", createdAt: T0, createdBy: { id: "u1", name: "Omar Owner" } },
    ],
    ...over,
  };
}

export function renderWithQuery(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const view = render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return { ...view, client, rerenderWithQuery: (next: ReactElement) => view.rerender(<QueryClientProvider client={client}>{next}</QueryClientProvider>) };
}
