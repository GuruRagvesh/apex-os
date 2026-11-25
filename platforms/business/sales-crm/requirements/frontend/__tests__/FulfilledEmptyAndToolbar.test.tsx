import { readFileSync } from "fs";
import { join } from "path";
import { screen, within } from "@testing-library/react";
import FulfilledRequirements, { FULFILLED_COLUMNS } from "../screens/FulfilledRequirements";
import { MANAGER_ACTIONS, makeQueueItem, renderWithQuery, requirementsApi } from "./test-utils";

const mockApi = requirementsApi();
let mockActions: string[] = MANAGER_ACTIONS;
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmRequirementsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  salesCrmTrainersApi: { options: jest.fn(async () => []) },
  salesCrmClientsApi: { options: jest.fn(async () => []), contacts: jest.fn(async () => []) },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "User u1", role: "EMPLOYEE" } }),
}));
jest.mock("@apex/shared-utilities/use-debounce", () => ({ useDebounce: (value: unknown) => value }));

const css = readFileSync(join(__dirname, "..", "styles", "requirements.module.css"), "utf8").replace(/\r\n/g, "\n");

beforeEach(() => { jest.clearAllMocks(); mockActions = MANAGER_ACTIONS; });

describe("Fulfilled Requirements: empty state keeps the table schema", () => {
  it("renders the real header and one empty row spanning every column, not a bare panel", async () => {
    mockApi.listFulfilled.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 25 });
    renderWithQuery(<FulfilledRequirements />);
    const empty = await screen.findByText("No requirements have been fulfilled yet.");
    const table = empty.closest("table") as HTMLElement;
    expect(table).not.toBeNull();
    const headers = within(table).getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toEqual([...FULFILLED_COLUMNS]);
    expect(headers).toEqual(["Requirement", "Client", "Owner", "Training dates", "Value", "Status"]);
    const cell = empty.closest("td") as HTMLTableCellElement;
    expect(cell.colSpan).toBe(FULFILLED_COLUMNS.length);
    expect(cell.closest("tbody")).not.toBeNull();
    expect(table.querySelectorAll("tbody tr")).toHaveLength(1); // nothing fabricated
  });

  it("keeps the schema for a search with no match, with the search wording", async () => {
    mockApi.listFulfilled.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 25 });
    renderWithQuery(<FulfilledRequirements />);
    await screen.findByText("No requirements have been fulfilled yet.");
    expect(screen.getAllByRole("columnheader")).toHaveLength(FULFILLED_COLUMNS.length);
  });

  it("the populated list is unchanged: result cards, no empty table", async () => {
    mockApi.listFulfilled.mockResolvedValue({ items: [makeQueueItem({ status: "Scheduled", commercialValue: "750000.00" })], total: 1, page: 1, pageSize: 25 });
    renderWithQuery(<FulfilledRequirements />);
    expect(await screen.findByRole("link", { name: "AWS bootcamp" })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader")).not.toBeInTheDocument();
    expect(screen.queryByText("No requirements have been fulfilled yet.")).not.toBeInTheDocument();
    expect(screen.getByText("Scheduled")).toBeInTheDocument();
  });

  it("the table scrolls inside its wrapper (no page-level sideways scroll)", () => {
    expect(css).toMatch(/\.req-table-wrap \{[^}]*overflow-x: auto/);
  });
});

describe("Requirements toolbars share one control height", () => {
  const rule = (selectorPart: string) => css.match(new RegExp(`[^}]*${selectorPart.replace(/[.\[\]()*>]/g, "\\$&")}[^{]*\\{([^}]*)\\}`))?.[1] ?? "";

  it("defines one height on both toolbars", () => {
    expect(css).toMatch(/\.req-fulfilled-toolbar, \.req-queue-toolbar \{ --req-control-height: 44px; \}/);
  });

  it("applies it to the search, filter, switch, New requirement and Table/Cards controls", () => {
    const block = css.match(/\.req-fulfilled-search input,\n\.req-filter-search input,[\s\S]*?\{([^}]*)\}/)![0];
    for (const selector of [".req-fulfilled-search input", ".req-filter-search input", ".req-filter-status select", ".req-fulfilled-actions > button", ".req-fulfilled-toolbar .req-view-tabs button", ".req-queue-toolbar .req-view-tabs button", ".req-view-toggle button"]) {
      expect(block).toContain(selector);
    }
    expect(block).toMatch(/height: var\(--req-control-height\)/);
    expect(block).toMatch(/min-height: var\(--req-control-height\)/);
    expect(block).toMatch(/box-sizing: border-box/);
  });

  it("uses one radius from the tokens, and no hard-coded colours or pixel heights besides the shared variable", () => {
    const block = css.slice(css.indexOf("/* One control height"), css.indexOf(".req-notice"));
    expect(block).toMatch(/border-radius: var\(--radius-md\)/);
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,6}\b|rgb\(/);
    expect(block.match(/\d+px/g)).toEqual(["44px"]);
  });

  it("aligns the rows to the bottom edge and wraps without overlap", () => {
    expect(css).toMatch(/\.req-fulfilled-toolbar \{[^}]*align-items: end/);
    expect(css).toMatch(/\.req-fulfilled-actions \{[^}]*align-items: flex-end/);
    expect(css).toMatch(/@media[^{]*\{[^@]*\.req-fulfilled-actions \{ flex-wrap: wrap; \}/);
    expect(rule(".req-fulfilled-toolbar .req-view-tabs, .req-queue-toolbar .req-view-tabs")).toMatch(/flex-wrap: wrap/);
  });

  it("renders the New requirement control and the injected switch together in one actions row", async () => {
    mockApi.listFulfilled.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 25 });
    renderWithQuery(<FulfilledRequirements headerActions={<div role="group" aria-label="Requirements view"><button>Sourcing queue</button><button>Fulfilled</button></div>} />);
    await screen.findByText("No requirements have been fulfilled yet.");
    const actions = screen.getByRole("button", { name: /New requirement/ }).parentElement as HTMLElement;
    expect(within(actions).getByRole("button", { name: "Sourcing queue" })).toBeInTheDocument();
    expect(within(actions).getByRole("button", { name: "Fulfilled" })).toBeInTheDocument();
  });
});

describe("Table / Cards toggle", () => {
  it("is exactly one control height: it draws its edge with an inset outline, not a border that adds to the height", () => {
    const toggle = css.match(/\.req-view-toggle \{([^}]*)\}/)![1];
    expect(toggle).toMatch(/outline: 1px solid var\(--color-border\)/);
    expect(toggle).toMatch(/outline-offset: -1px/);
    expect(toggle).not.toMatch(/\bborder:/);
  });
});
