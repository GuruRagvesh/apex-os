import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { RequirementDetail, RequirementMatch, RequirementQueueItem, RequirementQueuePage } from "@apex/sales-crm-shared";

export const T0 = "2026-11-05T10:00:00.000Z";
export const T1 = "2026-11-06T09:30:00.000Z";

export const SOURCER_ACTIONS = ["crm.workspace.open", "sourcing.work", "trainers.view"];
export const MANAGER_ACTIONS = ["crm.workspace.open", "requirements.manage", "requirements.budget.view", "sourcing.work", "delivery.work", "trainers.view", "clients.view"];
export const VIEWER_ACTIONS = ["crm.workspace.open"];

/** A rejection shaped like the authenticated client's: the server's JSON body plus `status`. */
export const serverError = (status: number, message: string, extra: Record<string, unknown> = {}) => ({ status, message, ...extra });

export function requirementsApi() {
  return {
    queue: jest.fn(), listFulfilled: jest.fn(), get: jest.fn(), createDirect: jest.fn(), update: jest.fn(), setFulfilledStatus: jest.fn(), addActivity: jest.fn(), addNote: jest.fn(),
    matches: jest.fn(async () => []), recalculate: jest.fn(), selectTrainer: jest.fn(), bulkSelect: jest.fn(), review: jest.fn(), addDocumentLink: jest.fn(), deleteDocument: jest.fn(),
  };
}

export function makeQueueItem(over: Partial<RequirementQueueItem> = {}): RequirementQueueItem {
  return {
    id: "r1", code: "REQ-001", title: "AWS bootcamp", details: "Fifteen engineers", priority: "High", status: "Pending", timeline: null, origin: "LEAD", sourcingState: "SOURCING_MANAGED", category: null,
    technologies: ["AWS", "Terraform"], deliveryMode: null, location: "Pune", batchSize: 15, numberOfBatches: null, costMode: null, trainingDuration: null, customTrainingCategory: null,
    trainingStartDate: "2026-12-01", trainingEndDate: "2026-12-05", requirementBudget: "500000.00", commercialValue: null, costPerUnit: null, trainerBudget: "200000.00",
    lead: { id: "l1", company: "Acme Corp" }, client: { id: "c1", companyName: "Acme Corp" }, poc: { id: "p1", firstName: "Priya", lastName: "Shah", email: "priya@acme.test", phone: null, designation: "Head of L and D" },
    owner: { id: "u1", name: "Omar Owner" }, sourcingLead: { id: "u2", name: "Sam Sourcer" }, createdBy: { id: "u1", name: "Omar Owner" }, transferredAt: null, createdAt: T0, updatedAt: T0,
    trainerCounts: { selected: 1, reviewing: 1, approved: 0, rejected: 0 }, sourcingStatus: "Under review", isDelayed: false, hasClientPo: false, ...over,
  };
}

export function makeQueuePage(items: RequirementQueueItem[] = [makeQueueItem()], over: Partial<RequirementQueuePage> = {}): RequirementQueuePage {
  return { items, total: items.length, page: 1, pageSize: 25, view: "all", summary: { unsourcedRequirements: 4, profilesUnderReview: 3, approvedProfiles: 2, delayedRequirements: 1 }, ...over };
}

export function makeDetail(over: Partial<RequirementDetail> = {}): RequirementDetail {
  const { trainerCounts, ...base } = makeQueueItem();
  void trainerCounts;
  return {
    ...base,
    access: { canEdit: true, canMutateBudget: true, canContribute: true, canSource: true, canDeliver: false },
    activities: [{ id: "a1", activityType: "CREATED", comment: "Requirement created", occurredAt: T0, createdBy: { id: "u1", name: "Omar Owner" } }],
    notes: [{ id: "n1", body: "Client wants a hands-on format", category: null, isPinned: false, visibility: "OWNER", createdAt: T0, createdBy: { id: "u1", name: "Omar Owner" } }],
    trainers: [
      { id: "m1", trainerId: "t1", status: "REVIEWING", rejectionReason: null, reviewedAt: null, proposedRate: "15000.00", approvedRate: null, trainer: { id: "t1", firstName: "Ravi", lastName: "Kumar", technologies: ["AWS"], availability: "AVAILABLE" } },
      { id: "m2", trainerId: "t2", status: "APPROVED", rejectionReason: null, reviewedAt: T0, proposedRate: "17000.00", approvedRate: "16000.00", trainer: { id: "t2", firstName: "Nina", lastName: "Rao", technologies: ["Terraform"], availability: "AVAILABLE" } },
    ],
    documents: [{ id: "d1", category: "CLIENT_PO", status: "UPLOADED", version: 1, createdAt: T0, fileName: "po-001", mimeType: "text/uri-list", sizeBytes: 0, storageKind: "EXTERNAL_LINK", url: "https://files.test/po-001", canDownload: false }],
    ...over,
  };
}

export function makeMatch(over: Partial<RequirementMatch> = {}): RequirementMatch {
  return {
    rank: 1, matchScore: 110450, matchPercent: 100, matchedTechnologies: ["AWS", "Terraform"], missingTechnologies: [], rating: 4.5, experienceYears: 9, previouslyEmpaneledForClient: true, mappingStatus: null,
    trainer: { id: "t9", firstName: "Maya", lastName: "Iyer", technologies: ["AWS", "Terraform"], availability: "AVAILABLE", location: "Pune", dailyRate: "18000.00" }, ...over,
  };
}

export function renderWithQuery(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const view = render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return { ...view, client, rerenderWithQuery: (next: ReactElement) => view.rerender(<QueryClientProvider client={client}>{next}</QueryClientProvider>) };
}
