import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { TrainerDetail, TrainerListItem, TrainerListPage } from "@apex/sales-crm-shared";

export const T0 = "2026-11-05T10:00:00.000Z";

export const VIEWER_ACTIONS = ["crm.workspace.open", "trainers.view"];
export const SOURCING_ACTIONS = ["crm.workspace.open", "trainers.view", "trainers.manage", "leads.activity.create", "requirements.manage", "sourcing.trainer_budget.view", "clients.view"];

/** A rejection shaped like the authenticated client's: the server's JSON body plus `status`. */
export const serverError = (status: number, message: string, extra: Record<string, unknown> = {}) => ({ status, message, ...extra });

export function trainerApi() {
  return {
    list: jest.fn(),
    options: jest.fn(async () => []),
    get: jest.fn(),
    requirements: jest.fn(async () => ({ items: [], total: 0, page: 1, pageSize: 5 })),
    create: jest.fn(),
    update: jest.fn(),
    addActivity: jest.fn(),
    addFeedback: jest.fn(),
    addDocumentLink: jest.fn(),
  };
}

export function makeListItem(over: Partial<TrainerListItem> = {}): TrainerListItem {
  return {
    id: "t1", firstName: "Ravi", lastName: "Kumar", email: "ravi@trainers.test", phone: "+919000000010", status: "Active", availability: "AVAILABLE", location: "Pune",
    technologies: ["Java", "Spring", "Kafka", "Docker", "Kubernetes"], experienceYears: 8, dailyRate: "15000.00", canViewRate: true, owner: { id: "u1", name: "Omar Owner" },
    averageRating: 4.3, reviewCount: 3, createdAt: T0, updatedAt: T0, ...over,
  };
}

export function makeListPage(items: TrainerListItem[] = [makeListItem()], over: Partial<TrainerListPage> = {}): TrainerListPage {
  return { items, total: items.length, page: 1, pageSize: 25, stats: { empanelledTrainers: items.length, readyAvailable: 1, assignedOnRole: 0, averageRating: 4.3 }, ...over };
}

export function makeDetail(over: Partial<TrainerDetail> = {}): TrainerDetail {
  return {
    id: "t1", firstName: "Ravi", lastName: "Kumar", email: "ravi@trainers.test", phone: "+919000000010", status: "Active", trainerCode: "TR-001", availability: "AVAILABLE",
    location: "Pune", technologies: ["Java", "Spring", "Kafka", "Docker", "Kubernetes", "Go", "Rust", "Python"], trainingTopics: ["Microservices"], certifications: [], education: "B.Tech",
    experienceYears: 8, trainingExperienceYears: 5, dailyRate: "15000.00", canViewRate: true, deliveryModes: ["Online"], preferredLocations: [], availableFrom: null, previousClients: [],
    owner: { id: "u1", name: "Omar Owner" }, ownerId: "u1", createdAt: T0, updatedAt: T0, access: { canEdit: true },
    averageRating: 4, clients: [{ id: "m1", status: "ACTIVE", empanelledAt: null, client: { id: "c1", companyName: "Acme Corp" } }],
    activities: [{ id: "a1", activityType: "Screening call", comment: "Strong on Spring", occurredAt: T0, createdBy: { id: "u1", name: "Omar Owner" } }],
    feedback: [
      { id: "fb1", rating: 5, comment: "Great delivery", requirementId: "r1", createdAt: T0, createdBy: { id: "u2", name: "Dana Delivery" } },
      { id: "fb2", rating: 3, comment: null, requirementId: null, createdAt: T0, createdBy: null },
    ],
    documents: [{ id: "d1", category: "RESUME", status: "UPLOADED", version: 2, createdAt: T0, fileName: "ravi-cv.pdf", mimeType: "text/uri-list", sizeBytes: 0, url: "https://files.test/ravi-cv" }],
    stats: { feedbackCount: 2, clientCount: 1, activityCount: 1, documentCount: 1 },
    ...over,
  };
}

export function renderWithQuery(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const view = render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return { ...view, client, rerenderWithQuery: (next: ReactElement) => view.rerender(<QueryClientProvider client={client}>{next}</QueryClientProvider>) };
}
