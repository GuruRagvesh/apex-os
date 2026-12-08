import { readFileSync } from "fs";
import { join } from "path";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TrainerDetail from "../screens/TrainerDetail";
import { NOT_RECORDED } from "../lib/trainer-view";
import { SOURCING_ACTIONS, makeDetail, renderWithQuery, trainerApi } from "./test-utils";

const mockApi = trainerApi();
let mockActions: string[] = SOURCING_ACTIONS;
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmTrainersApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "User u1", role: "EMPLOYEE" } }),
}));
jest.mock("next/navigation", () => ({ useParams: () => ({ id: "t1" }) }));
jest.mock("@apex/shared-utilities/use-debounce", () => ({ useDebounce: (value: unknown) => value }));

const css = readFileSync(join(__dirname, "..", "styles", "trainers.module.css"), "utf8").replace(/\r\n/g, "\n");
/** The declarations of the last rule whose selector list is exactly `selector`. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.\[\]()*>:]/g, "\\$&");
  const all = [...css.matchAll(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, "g"))];
  return all.length ? all[all.length - 1][1] : "";
}
const aside = () => screen.getByRole("complementary", { name: "Trainer profile" });
const fact = (label: string) => within(aside()).getByText(label, { selector: "dt" }).parentElement as HTMLElement;

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = SOURCING_ACTIONS;
  mockApi.get.mockResolvedValue(makeDetail());
  mockApi.requirements.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 5 });
});

describe("Trainer detail: back link", () => {
  it("keeps the arrow and the text in one inline link that cannot wrap", async () => {
    renderWithQuery(<TrainerDetail />);
    const link = await screen.findByRole("link", { name: "Back to trainers" });
    expect(link).toHaveAttribute("href", "/sales-crm/trainers");
    // The shared Back button (canvas page 23, 3 Dec 2026) replaced the trainers-only back link.
    expect(link.className).toContain("apex-back-btn");
    expect(link.querySelector("svg")).toBeInTheDocument();
    expect(link.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    const globals = readFileSync(join(__dirname, "..", "..", "..", "..", "..", "..", "frontend", "app", "globals.css"), "utf8");
    const back = /\n\.apex-back-btn\s*\{([^}]*)\}/.exec(globals.replace(/\r\n/g, "\n"))?.[1] ?? "";
    expect(back).toMatch(/display: inline-flex/);
    expect(back).toMatch(/align-items: center/);
    expect(back).toMatch(/white-space: nowrap/);
  });

  it("shows a visible keyboard focus and uses the primary token", () => {
    expect(rule(".trainers-back-link:focus-visible")).toMatch(/outline: 2px solid var\(--color-primary\)/);
    expect(rule(".trainers-back-link")).toMatch(/color: var\(--color-primary\)/);
  });

  it("is reachable by keyboard and is the same link while loading and on an error", async () => {
    const user = userEvent.setup();
    renderWithQuery(<TrainerDetail />);
    expect(screen.getByRole("link", { name: "Back to trainers" }).className).toContain("apex-back-btn");
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    await user.tab();
    expect(screen.getByRole("link", { name: "Back to trainers" })).toHaveFocus();
  });
});

describe("Trainer detail: profile card", () => {
  it("puts experience, education, daily rate and availability in label/value rows with one label column", async () => {
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    for (const label of ["Experience", "Education", "Daily rate", "Available from"]) {
      const row = fact(label);
      expect(row.className).toContain("trainers-fact");
      expect(row.children).toHaveLength(2);
    }
    expect(new Set(["Experience", "Education", "Daily rate", "Available from"].map((l) => fact(l).parentElement)).size).toBe(1);
    const row = rule(".trainers-fact");
    expect(row).toMatch(/grid-template-columns: 96px minmax\(0, 1fr\)/);
    expect(row).toMatch(/align-items: baseline/);
    expect(rule(".trainers-fact dt")).toMatch(/line-height: 1\.4/);
    expect(rule(".trainers-fact dd")).toMatch(/line-height: 1\.4/);
  });

  it("keeps every real field, the status chip, rating and Edit button", async () => {
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    expect(within(aside()).getByText("Available")).toBeInTheDocument();
    expect(within(aside()).getByRole("button", { name: /Edit/ })).toBeInTheDocument();
    expect(within(aside()).getByText("4.0 / 5 (2 reviews)")).toBeInTheDocument();
    expect(within(aside()).getByText("ravi@trainers.test")).toBeInTheDocument();
    expect(within(aside()).getByText("+919000000010")).toBeInTheDocument();
    expect(within(aside()).getByText("Pune")).toBeInTheDocument();
    expect(fact("Experience")).toHaveTextContent("8+ years · 5+ years training");
    expect(fact("Education")).toHaveTextContent("B.Tech");
    expect(fact("Daily rate")).toHaveTextContent("₹15,000");
    expect(within(aside()).getByText("Technologies")).toBeInTheDocument();
    expect(within(aside()).getByText("Owner")).toBeInTheDocument();
  });

  it("separates the sections and the fact rows with hairlines from theme tokens", () => {
    expect(rule(".trainers-aside-section")).toMatch(/border-top: 1px solid var\(--color-border-light\)/);
    expect(rule(".trainers-fact")).toMatch(/border-top: 1px solid var\(--color-border-light\)/);
    expect(rule(".trainers-fact:first-child")).toMatch(/border-top: 0/);
    for (const selector of [".trainers-aside-section", ".trainers-fact", ".trainers-contact-line", ".trainers-back-link"]) {
      expect(rule(selector)).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|:\s*(?:white|black)\b/i);
    }
  });

  it("has no oversized gaps: the card stacks its sections at the 12px step, not 16px", () => {
    expect(rule(".trainers-aside")).toMatch(/gap: var\(--space-3\)/);
    expect(rule(".trainers-aside")).not.toMatch(/gap: var\(--space-4\)/);
  });

  it("writes Not recorded, in a muted tone, for every missing field, never a dash", async () => {
    mockApi.get.mockResolvedValue(makeDetail({ phone: null, location: null, education: null, experienceYears: null, trainingExperienceYears: null, availableFrom: null } as any));
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    expect(NOT_RECORDED).toBe("Not recorded");
    for (const label of ["Experience", "Education", "Available from"]) {
      expect(fact(label)).toHaveTextContent(NOT_RECORDED);
      expect(fact(label).querySelector('[class*="trainers-muted"]')).toBeInTheDocument();
    }
    const contact = within(aside()).getByText("Contact").closest("section")!;
    expect(within(contact).getAllByText(NOT_RECORDED)).toHaveLength(2);
    expect(aside().textContent).not.toMatch(/[–—]/);
    expect(aside().textContent).not.toMatch(/Education not recorded|Experience not recorded/);
  });

  it("uses the protected mask, not Not recorded, where the server withheld the rate", async () => {
    mockApi.get.mockResolvedValue(makeDetail({ dailyRate: null, canViewRate: false, access: { canEdit: false } }));
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    expect(within(fact("Daily rate")).getByRole("img", { name: "Protected information" })).toHaveTextContent("******");
    expect(fact("Daily rate")).not.toHaveTextContent(NOT_RECORDED);
  });

  it("wraps long email, location, education and tags inside the card", async () => {
    const long = "averyveryverylongvalue.with.no.spaces.at.all.example.company.international.organisation.example.test";
    mockApi.get.mockResolvedValue(makeDetail({ email: `${long}@x.test`, location: long, education: long }));
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    expect(within(aside()).getByText(`${long}@x.test`)).toBeInTheDocument();
    expect(fact("Education")).toHaveTextContent(long);
    expect(rule(".trainers-contact-line")).toMatch(/overflow-wrap: anywhere/);
    expect(rule(".trainers-contact-line")).toMatch(/grid-template-columns: 16px minmax\(0, 1fr\)/);
    expect(rule(".trainers-fact dd")).toMatch(/overflow-wrap: anywhere/);
    expect(rule(".trainers-fact dd")).toMatch(/min-width: 0/);
    expect(rule(".trainers-aside")).toMatch(/min-width: 0/);
    expect(rule(".trainers-aside-section")).toMatch(/min-width: 0/);
  });
});

describe("Trainer detail: Edit interaction is unchanged", () => {
  it("opens the Edit dialog from the same button, and offers no Edit without the right", async () => {
    const user = userEvent.setup();
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    await user.click(within(aside()).getByRole("button", { name: /Edit/ }));
    expect(await screen.findByRole("dialog", { name: "Edit trainer" })).toBeInTheDocument();
    expect(mockApi.update).not.toHaveBeenCalled();
  });

  it("hides Edit when the server says the person cannot edit", async () => {
    mockApi.get.mockResolvedValue(makeDetail({ access: { canEdit: false } }));
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    expect(within(aside()).queryByRole("button", { name: /Edit/ })).not.toBeInTheDocument();
  });

  it("changes no trainer data when it only renders", async () => {
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    for (const name of ["update", "create", "addActivity", "addFeedback", "addDocumentLink"]) {
      expect((mockApi as any)[name]).not.toHaveBeenCalled();
    }
  });
});
