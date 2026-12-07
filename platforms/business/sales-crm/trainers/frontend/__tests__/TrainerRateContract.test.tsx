/**
 * The trainer rate contract: the SERVER says whether this person may see rates (`canViewRate`); the browser only renders it.
 *   canViewRate false                  -> "Hidden"       (no rate is ever sent)
 *   canViewRate true, dailyRate null   -> "Not recorded"
 *   canViewRate true, dailyRate value  -> the formatted rate
 */
import { readFileSync } from "fs";
import { join } from "path";
import { render, screen, within } from "@testing-library/react";
import TrainerDetail from "../screens/TrainerDetail";
import TrainerList from "../screens/TrainerList";
import { trainerRateKind } from "@apex/sales-crm-shared";
import { SOURCING_ACTIONS, makeDetail, makeListItem, makeListPage, renderWithQuery, trainerApi } from "./test-utils";

const mockApi = trainerApi();
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmTrainersApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: SOURCING_ACTIONS } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "User u1", role: "EMPLOYEE" } }),
}));
jest.mock("next/navigation", () => ({ useParams: () => ({ id: "t1" }), useRouter: () => ({ push: jest.fn() }), usePathname: () => "/sales-crm/trainers", useSearchParams: () => new URLSearchParams() }));
jest.mock("@apex/shared-utilities/use-debounce", () => ({ useDebounce: (value: unknown) => value }));

const aside = () => screen.getByRole("complementary", { name: "Trainer profile" });
const rateRow = () => within(aside()).getByText("Daily rate", { selector: "dt" }).parentElement as HTMLElement;

beforeEach(() => {
  jest.clearAllMocks();
  mockApi.requirements.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 5 });
});

describe("rate kinds", () => {
  it("maps the server's two facts to exactly three readings", () => {
    expect(trainerRateKind(false, null)).toBe("hidden");
    expect(trainerRateKind(false, "15000.00")).toBe("hidden"); // a rate is never shown when the server says it is not visible
    expect(trainerRateKind(true, null)).toBe("not-recorded");
    expect(trainerRateKind(true, "15000.00")).toBe("value");
  });
  it("a server that predates the flag keeps the old reading", () => {
    expect(trainerRateKind(undefined, null)).toBe("hidden");
    expect(trainerRateKind(undefined, "15000.00")).toBe("value");
  });
});

describe("Trainer detail: the three readings", () => {
  it("canViewRate with no recorded rate reads Not recorded (Super Admin, Admin, an authorised Manager or Sourcing user)", async () => {
    mockApi.get.mockResolvedValue(makeDetail({ dailyRate: null, canViewRate: true }));
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    expect(rateRow()).toHaveTextContent("Not recorded");
    expect(rateRow()).not.toHaveTextContent("******");
  });

  it("a person who may not see rates reads the protected mask, never Not recorded, and no value", async () => {
    mockApi.get.mockResolvedValue(makeDetail({ dailyRate: null, canViewRate: false }));
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    expect(within(rateRow()).getByRole("img", { name: "Protected information" })).toHaveTextContent("******");
    expect(rateRow()).not.toHaveTextContent("Not recorded");
  });

  it("canViewRate with a rate shows the formatted rate", async () => {
    mockApi.get.mockResolvedValue(makeDetail({ dailyRate: "15000.00", canViewRate: true }));
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    expect(rateRow()).toHaveTextContent("₹15,000");
  });

  it("does not render a stored rate if the response says the person may not see it (defence in depth)", async () => {
    mockApi.get.mockResolvedValue(makeDetail({ dailyRate: "15000.00", canViewRate: false }));
    renderWithQuery(<TrainerDetail />);
    await screen.findByRole("heading", { name: "Ravi Kumar" });
    expect(within(rateRow()).getByRole("img", { name: "Protected information" })).toHaveTextContent("******");
    expect(rateRow()).not.toHaveTextContent("15,000");
  });
});

describe("Trainer list: the three readings, and agreement with the detail", () => {
  it("shows Not recorded, a protected mask and a value in the matching rows", async () => {
    mockApi.list.mockResolvedValue(makeListPage([
      makeListItem({ id: "a", firstName: "Asha", lastName: "Empty", dailyRate: null, canViewRate: true }),
      makeListItem({ id: "b", firstName: "Bala", lastName: "Withheld", dailyRate: null, canViewRate: false }),
      makeListItem({ id: "c", firstName: "Chitra", lastName: "Priced", dailyRate: "9500.00", canViewRate: true }),
    ]));
    renderWithQuery(<TrainerList />);
    await screen.findByText("Asha Empty");
    // The nearest ancestor of the name that also holds that trainer's "Daily rate" (a table row or a card).
    const card = (name: string) => {
      let node = screen.getAllByText(name)[0] as HTMLElement | null;
      while (node && !/Daily rate/.test(node.textContent ?? "")) node = node.parentElement;
      return node as HTMLElement;
    };
    expect(within(card("Asha Empty")).getAllByText("Not recorded").length).toBeGreaterThan(0);
    expect(within(card("Bala Withheld")).getAllByRole("img", { name: "Protected information" }).length).toBeGreaterThan(0);
    expect(card("Chitra Priced")).toHaveTextContent("₹9,500");
  });
});

describe("no browser-side visibility logic", () => {
  const read = (path: string) => readFileSync(join(__dirname, "..", "..", "..", path), "utf8");
  it("the helper and the renderers never look at roles, actions or ownership", () => {
    for (const file of ["shared/frontend/lib/trainer-rate.ts", "trainers/frontend/components/RateText.tsx"]) {
      const text = read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, ""); // code only: the comments explain the rule in words
      expect(text).not.toMatch(/role|ADMIN|SUPER_ADMIN|MANAGER|useAuth|useSalesCrmAccess|actions|ownerId|isAdmin/);
    }
    expect(read("trainers/frontend/screens/TrainerDetail.tsx")).toMatch(/RateText canViewRate=\{trainer\.canViewRate\}/);
    expect(read("trainers/frontend/screens/TrainerList.tsx")).not.toMatch(/dailyRate === null/);
  });
});
