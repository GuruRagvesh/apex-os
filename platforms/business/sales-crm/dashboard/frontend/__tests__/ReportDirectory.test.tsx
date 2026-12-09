import type * as React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import AnalyticsCatalogue from "../components/AnalyticsCatalogue";
import { ANALYTICS_SECTION_CATALOGUE, REPORT_CATALOGUE } from "../lib/report-catalogue";
import { DIRECTORY_PAGE, arrangeDirectory, directoryCards, priorityRank, searchDirectory } from "../lib/report-directory";

/**
 * Analytics and Reports directory (2026-12-08): header, Settings menu, cards and their menu, liked / pinned ordering, Load More,
 * search across unrevealed items, hide and restore, delete confirmation, unavailable flows, per-user state and keyboard use.
 */

type Prefs = { liked: string[]; pinned: string[]; hidden: string[] };
const mockDirectory = jest.fn();
const mockUpdate = jest.fn();
const mockDelete = jest.fn();
let mockEntitlement: any = null;
let mockUser = { id: "m1", name: "Manager One" };
const replace = jest.fn();

jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmTeamDashboardApi: {
    directory: (...a: unknown[]) => mockDirectory(...a),
    updateDirectoryPreferences: (...a: unknown[]) => mockUpdate(...a),
    deleteDirectoryItems: (...a: unknown[]) => mockDelete(...a),
  },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: mockEntitlement }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: mockUser }),
}));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), replace }),
  usePathname: () => "/sales-crm/analytics",
  useSearchParams: () => new URLSearchParams(),
}));

const MANAGER = ["crm.workspace.open", "dashboard.analytics.view", "dashboard.reports.view", "dashboard.revenue.view", "trainers.view", "dashboard.export"];
const entitle = (actions: string[]) => ({ hasWorkspaceAccess: true, actions, scope: { level: "TEAM", overridden: false } });
const builtIn = { builtIn: true, ownerId: null, canEdit: false, canDelete: false, canShare: false, canSchedule: false };
const ITEMS = [
  ...REPORT_CATALOGUE.map((report) => ({ id: `report:${report.slug}`, kind: "report" as const, key: report.slug, title: report.title, ...builtIn })),
  ...ANALYTICS_SECTION_CATALOGUE.map((page) => ({ id: `analytics:${page.section}`, kind: "analytics" as const, key: page.section, title: page.title, ...builtIn })),
];
const TOTAL = ITEMS.length; // 19

/** A tiny server: one preference document per user, changed only by that user's own calls. */
const store: Record<string, Prefs> = {};
const prefsOf = (userId: string) => (store[userId] ??= { liked: [], pinned: [], hidden: [] });
function serve(items: Array<Record<string, unknown>> = ITEMS) {
  mockDirectory.mockImplementation(async () => ({ items, preferences: JSON.parse(JSON.stringify(prefsOf(mockUser.id))) }));
  mockUpdate.mockImplementation(async (change: { ids: string[]; liked?: boolean; pinned?: boolean; hidden?: boolean }) => {
    const prefs = prefsOf(mockUser.id);
    for (const key of ["liked", "pinned", "hidden"] as const) {
      if (change[key] === undefined) continue;
      const set = new Set(prefs[key]);
      for (const id of change.ids) (change[key] ? set.add(id) : set.delete(id));
      prefs[key] = [...set];
    }
    return { items, preferences: JSON.parse(JSON.stringify(prefs)) };
  });
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><AnalyticsCatalogue /></QueryClientProvider>);
}
const cardTitles = () => screen.queryAllByTestId("directory-card").map((card) => within(card).getByRole("heading").textContent);
const card = (title: string) => screen.getAllByTestId("directory-card").find((node) => within(node).getByRole("heading").textContent === title)!;
const iconClass = (node: Element) => node.querySelector("svg")?.getAttribute("class") ?? "";

beforeEach(() => {
  for (const key of Object.keys(store)) delete store[key];
  jest.clearAllMocks();
  mockEntitlement = entitle(MANAGER);
  mockUser = { id: "m1", name: "Manager One" };
  serve();
});

describe("directory arrangement (pure)", () => {
  const cards = (prefs: Prefs) => directoryCards(ITEMS, prefs);

  it("orders liked and pinned, then liked, then pinned, alphabetical in each, each item once", () => {
    const prefs = { liked: ["report:sources", "report:activity", "analytics:revenue"], pinned: ["report:activity", "report:duplicates", "analytics:overview", "analytics:revenue"], hidden: [] };
    const { priority } = arrangeDirectory(cards(prefs), 0);
    expect(priority.map((c) => c.title)).toEqual(["Activity Report", "Revenue", "Lead Source Report", "Lead Duplicate Report", "Overview"]);
    expect(priority.map(priorityRank)).toEqual([0, 0, 1, 2, 2]);
    expect(new Set(priority.map((c) => c.id)).size).toBe(priority.length);
  });

  it("puts pinned first when nothing is liked; the rest come in pages, alphabetical, below them", () => {
    const all = cards({ liked: [], pinned: ["report:pipeline"], hidden: [] });
    const first = arrangeDirectory(all, 0);
    expect(first.priority.map((c) => c.title)).toEqual(["Lead Pipeline Report"]);
    expect(first.revealed).toEqual([]);
    expect(first.remaining).toBe(TOTAL - 1);
    const page = arrangeDirectory(all, DIRECTORY_PAGE);
    expect(page.revealed.map((c) => c.title)).toEqual([...page.revealed.map((c) => c.title)].sort((a, b) => a.localeCompare(b)));
    expect(page.revealed.some((c) => c.id === "report:pipeline")).toBe(false);
    expect(arrangeDirectory(all, 999).remaining).toBe(0);
  });

  it("leaves hidden items out of the directory and out of search", () => {
    const all = cards({ liked: ["report:activity"], pinned: [], hidden: ["report:activity", "report:sources"] });
    const arranged = arrangeDirectory(all, 999);
    expect([...arranged.priority, ...arranged.revealed].some((c) => c.id === "report:activity" || c.id === "report:sources")).toBe(false);
    expect(searchDirectory(all, "source").map((c) => c.id)).toEqual([]);
  });

  it("searches names and descriptions, case-insensitive, every word must match", () => {
    const all = cards({ liked: [], pinned: [], hidden: [] });
    expect(searchDirectory(all, "  DUPLICATE ").map((c) => c.title)).toEqual(["Lead Duplicate Report"]);
    expect(searchDirectory(all, "pipeline value").map((c) => c.title)).toEqual(["Revenue"]);
    expect(searchDirectory(all, "")).toEqual([]);
  });
});

describe("Analytics and Reports page", () => {
  it("shows the title, Search reports beside it and the Settings menu with nine options, icons and order", async () => {
    const user = userEvent.setup();
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "Analytics and Reports" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search reports" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Settings" }));
    const items = within(screen.getByRole("menu", { name: "Settings" })).getAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual(["Create New Report", "Edit Existing Report", "Schedule Reports", "Share Reports", "Like Reports", "Pin Reports", "Convert to Dashboard", "Hide Reports", "Delete Reports"]);
    const icons = ["lucide-file-plus", "lucide-pencil", "lucide-calendar-clock", "lucide-share2", "lucide-heart", "lucide-pin", "lucide-layout-dashboard", "lucide-eye-off", "lucide-trash2"];
    items.forEach((item, i) => expect(iconClass(item)).toContain(icons[i]));
  });

  it("with nothing liked or pinned shows the empty state and Load More, which reveals pages until none remain; Show Less collapses them", async () => {
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText("No liked or pinned reports yet")).toBeInTheDocument();
    expect(cardTitles()).toEqual([]);
    expect(screen.queryByRole("button", { name: "Show Less" })).not.toBeInTheDocument();
    const more = screen.getByRole("button", { name: "Load More" });
    await user.click(more);
    expect(cardTitles()).toHaveLength(DIRECTORY_PAGE);
    expect(screen.getByRole("button", { name: "Show Less" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Load More" }));
    await user.click(screen.getByRole("button", { name: "Load More" }));
    await user.click(screen.getByRole("button", { name: "Load More" }));
    expect(cardTitles()).toHaveLength(TOTAL);
    expect(screen.queryByRole("button", { name: "Load More" })).not.toBeInTheDocument();
    expect(new Set(cardTitles()).size).toBe(TOTAL);

    // Show Less returns to the liked and pinned view, with focus back on Load More.
    await user.click(screen.getByRole("button", { name: "Show Less" }));
    expect(cardTitles()).toEqual([]);
    expect(screen.getByText("No liked or pinned reports yet")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Load More" })).toHaveFocus());
    expect(screen.queryByRole("button", { name: "Show Less" })).not.toBeInTheDocument();
  });

  it("each card has its name, description, heart, pin and a ⋮ menu in the required order, with no Related", async () => {
    const user = userEvent.setup();
    store.m1 = { liked: ["report:activity"], pinned: [], hidden: [] };
    renderPage();
    await screen.findByText("Activity Report");
    const activity = card("Activity Report");
    expect(within(activity).getByRole("link", { name: "Activity Report" })).toHaveAttribute("href", "/sales-crm/analytics/reports/activity");
    expect(within(activity).getByText("Activities by person, lead, type and date.")).toBeInTheDocument();
    expect(within(activity).getByRole("button", { name: "Like Activity Report" })).toHaveAttribute("aria-pressed", "true");
    expect(within(activity).getByRole("button", { name: "Pin Activity Report" })).toHaveAttribute("aria-pressed", "false");
    await user.click(within(activity).getByRole("button", { name: "More actions for Activity Report" }));
    const items = within(screen.getByRole("menu")).getAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual(["Pin", "Schedule", "Edit", "Unlike", "Convert to Dashboard", "Hide", "Delete"]);
    const icons = ["lucide-pin", "lucide-calendar-clock", "lucide-pencil", "lucide-heart", "lucide-layout-dashboard", "lucide-eye-off", "lucide-trash2"];
    items.forEach((item, i) => expect(iconClass(item)).toContain(icons[i]));
    expect(screen.queryByText(/Related/)).not.toBeInTheDocument();
  });

  it("liking and pinning from a card move it into the right group at once, without a reload", async () => {
    const user = userEvent.setup();
    store.m1 = { liked: ["report:sources"], pinned: ["analytics:overview"], hidden: [] };
    renderPage();
    await screen.findByText("Lead Source Report");
    expect(cardTitles()).toEqual(["Lead Source Report", "Overview"]);
    await user.click(screen.getByRole("button", { name: "Load More" }));
    await user.click(within(card("Activity Report")).getByRole("button", { name: "Pin Activity Report" }));
    await waitFor(() => expect(cardTitles().slice(0, 3)).toEqual(["Lead Source Report", "Activity Report", "Overview"]));
    await user.click(within(card("Activity Report")).getByRole("button", { name: "Like Activity Report" }));
    await waitFor(() => expect(cardTitles().slice(0, 3)).toEqual(["Activity Report", "Lead Source Report", "Overview"]));
    expect(cardTitles().filter((t) => t === "Activity Report")).toHaveLength(1);
    expect(mockDirectory).toHaveBeenCalledTimes(1);
    expect(store.m1).toEqual({ liked: ["report:sources", "report:activity"], pinned: ["analytics:overview", "report:activity"], hidden: [] });

    // Clearing both states drops it out of the priority group; it is still reachable.
    await user.click(within(card("Activity Report")).getByRole("button", { name: "More actions for Activity Report" }));
    await user.click(screen.getByRole("menuitem", { name: "Unpin" }));
    await user.click(within(card("Activity Report")).getByRole("button", { name: "Like Activity Report" }));
    await waitFor(() => expect(cardTitles().slice(0, 2)).toEqual(["Lead Source Report", "Overview"]));
  });

  it("search finds items Load More has not revealed; clearing it restores the directory", async () => {
    const user = userEvent.setup();
    store.m1 = { liked: ["report:activity"], pinned: [], hidden: ["report:new-leads"] };
    renderPage();
    await screen.findByText("Activity Report");
    const search = screen.getByRole("searchbox", { name: "Search reports" });
    await user.type(search, "duplicate");
    expect(cardTitles()).toEqual(["Lead Duplicate Report"]);
    expect(screen.queryByRole("button", { name: "Load More" })).not.toBeInTheDocument();
    await user.clear(search);
    await user.type(search, "created in the period");
    expect(cardTitles()).toEqual(["Lead Source Report"]); // New Lead Addition Report is hidden
    await user.clear(search);
    expect(cardTitles()).toEqual(["Activity Report"]);
    expect(screen.getByRole("button", { name: "Load More" })).toBeInTheDocument();
  });

  it("Like Reports selects items to like and unlike", async () => {
    const user = userEvent.setup();
    store.m1 = { liked: ["report:activity"], pinned: [], hidden: [] };
    renderPage();
    await screen.findByText("Activity Report");
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("menuitem", { name: "Like Reports" }));
    const dialog = screen.getByRole("dialog", { name: "Like Reports" });
    expect(within(dialog).getAllByRole("checkbox")).toHaveLength(TOTAL);
    await user.click(within(dialog).getByRole("checkbox", { name: /Activity Report/ }));
    await user.click(within(dialog).getByRole("checkbox", { name: /Revenue/ }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mockUpdate).toHaveBeenCalledWith({ ids: ["analytics:revenue"], liked: true });
    expect(mockUpdate).toHaveBeenCalledWith({ ids: ["report:activity"], liked: false });
    expect(cardTitles()).toEqual(["Revenue"]);
  });

  it("Pin Reports pins and unpins several items at once", async () => {
    const user = userEvent.setup();
    store.m1 = { liked: [], pinned: ["report:activity"], hidden: [] };
    renderPage();
    await screen.findByText("Activity Report");
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("menuitem", { name: "Pin Reports" }));
    const dialog = screen.getByRole("dialog", { name: "Pin Reports" });
    await user.click(within(dialog).getByRole("checkbox", { name: /Activity Report/ }));
    await user.click(within(dialog).getByRole("checkbox", { name: /Revenue/ }));
    await user.click(within(dialog).getByRole("checkbox", { name: /Lead Source Report/ }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mockUpdate).toHaveBeenCalledWith({ ids: expect.arrayContaining(["analytics:revenue", "report:sources"]), pinned: true });
    expect(mockUpdate).toHaveBeenCalledWith({ ids: ["report:activity"], pinned: false });
    expect(cardTitles()).toEqual(["Lead Source Report", "Revenue"]);
  });

  it("Convert to Dashboard on a card opens the list with that report ticked and says it is not available yet", async () => {
    const user = userEvent.setup();
    store.m1 = { liked: ["report:activity"], pinned: [], hidden: [] };
    renderPage();
    await screen.findByText("Activity Report");
    await user.click(within(card("Activity Report")).getByRole("button", { name: "More actions for Activity Report" }));
    await user.click(screen.getByRole("menuitem", { name: "Convert to Dashboard" }));
    const dialog = screen.getByRole("dialog", { name: "Convert to Dashboard" });
    expect(within(dialog).getByRole("checkbox", { name: /Activity Report/ })).toBeChecked();
    expect(within(dialog).getByRole("button", { name: "Convert (not available yet)" })).toBeDisabled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("Hide from a card removes it; Hide Reports with Show Hidden restores it", async () => {
    const user = userEvent.setup();
    store.m1 = { liked: ["report:activity", "report:sources"], pinned: [], hidden: [] };
    renderPage();
    await screen.findByText("Activity Report");
    await user.click(within(card("Activity Report")).getByRole("button", { name: "More actions for Activity Report" }));
    await user.click(screen.getByRole("menuitem", { name: "Hide" }));
    await waitFor(() => expect(cardTitles()).toEqual(["Lead Source Report"]));

    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("menuitem", { name: "Hide Reports" }));
    const dialog = screen.getByRole("dialog", { name: "Hide Reports" });
    expect(within(dialog).queryByRole("checkbox", { name: /Activity Report/ })).not.toBeInTheDocument();
    const toggle = within(dialog).getByRole("button", { name: "Show Hidden (1)" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    await user.click(toggle);
    const hidden = within(dialog).getByRole("checkbox", { name: /Activity Report/ });
    expect(hidden).toBeChecked();
    await user.click(hidden);
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(cardTitles()).toEqual(["Activity Report", "Lead Source Report"]));
    expect(store.m1.hidden).toEqual([]);
  });

  it("Delete Reports: built-in items cannot be chosen, so nothing can be deleted", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("No liked or pinned reports yet");
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete Reports" }));
    const dialog = screen.getByRole("dialog", { name: "Delete Reports" });
    expect(within(dialog).getByText(/Built-in reports and analytics pages cannot be deleted/)).toBeInTheDocument();
    expect(within(dialog).getAllByRole("checkbox").every((box) => (box as HTMLInputElement).disabled)).toBe(true);
    expect(within(dialog).getByRole("button", { name: "Delete selected" })).toBeDisabled();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("a deletable report: confirmation lists the selected names; the request names only report definitions", async () => {
    const user = userEvent.setup();
    const owned = { id: "report:activity", kind: "report" as const, key: "activity", title: "Activity Report", ...builtIn, builtIn: false, ownerId: "m1", canDelete: true };
    serve([owned, ...ITEMS.slice(1)]);
    store.m1 = { liked: ["report:activity"], pinned: [], hidden: [] };
    mockDelete.mockRejectedValue({ response: { data: { message: "Only a report's owner can delete it." } } });
    renderPage();
    await screen.findByText("Activity Report");
    await user.click(within(card("Activity Report")).getByRole("button", { name: "More actions for Activity Report" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    const dialog = screen.getByRole("dialog", { name: "Delete Reports" });
    expect(within(dialog).getByRole("checkbox", { name: /Activity Report/ })).toBeChecked();
    await user.click(within(dialog).getByRole("button", { name: "Delete selected" }));
    const confirm = screen.getByRole("dialog", { name: "Delete this report?" });
    expect(within(confirm).getByText("Activity Report")).toBeInTheDocument();
    expect(within(confirm).getByText(/CRM record stay as they are/)).toBeInTheDocument();
    await user.click(within(confirm).getByRole("button", { name: "Delete" }));
    expect(mockDelete).toHaveBeenCalledWith(["report:activity"]);
    expect(await within(confirm).findByRole("alert")).toHaveTextContent("Only a report's owner can delete it.");
    expect(cardTitles()).toEqual(["Activity Report"]);
  });

  it.each([
    ["Create New Report", "Create New Report", /Creating reports is not available yet/, null],
    ["Edit Existing Report", "Edit Existing Report", /Editing reports is not available yet/, "Edit (not available yet)"],
    ["Convert to Dashboard", "Convert to Dashboard", /Converting reports to Dashboard panels is not available yet/, "Convert (not available yet)"],
    ["Share Reports", "Share Reports", /Sharing reports is not available yet/, "Share (not available yet)"],
    ["Schedule Reports", "Schedule Reports", /Scheduling is not available yet/, "Schedule (not available yet)"],
  ])("%s is a labelled entry point that says it is not available yet", async (menu, title, notice, button) => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("No liked or pinned reports yet");
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("menuitem", { name: menu }));
    const dialog = screen.getByRole("dialog", { name: title });
    expect(within(dialog).getByText(notice)).toBeInTheDocument();
    if (button) expect(within(dialog).getByRole("button", { name: button })).toBeDisabled();
    if (menu === "Schedule Reports") {
      expect(within(dialog).getByRole("radio", { name: "Email" })).toBeChecked();
      expect(within(dialog).getByRole("radio", { name: "WhatsApp" })).toBeInTheDocument();
    }
    if (menu !== "Create New Report") {
      expect(within(dialog).getAllByRole("checkbox").length).toBe(TOTAL);
      await user.click(within(dialog).getByRole("button", { name: "Select all" }));
      expect(within(dialog).getAllByRole("checkbox").every((box) => (box as HTMLInputElement).checked)).toBe(true);
      expect(within(dialog).getByText(`${TOTAL} selected`)).toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: "Clear all" }));
      expect(within(dialog).getByText("0 selected")).toBeInTheDocument();
    }
    expect(within(dialog).queryByText(/saved|scheduled|shared|success/i)).not.toBeInTheDocument();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("keyboard: Arrow Down opens the Settings menu on its first item, arrows move, Escape closes it and returns focus", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("No liked or pinned reports yet");
    const settings = screen.getByRole("button", { name: "Settings" });
    settings.focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Create New Report" })).toHaveFocus();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Schedule Reports" })).toHaveFocus();
    await user.keyboard("{End}");
    expect(screen.getByRole("menuitem", { name: "Delete Reports" })).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Create New Report" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(settings).toHaveFocus();
    expect(settings).toHaveAttribute("aria-expanded", "false");
  });

  it("each person sees only their own likes and pins", async () => {
    store.m1 = { liked: ["report:activity"], pinned: [], hidden: [] };
    store.m2 = { liked: [], pinned: ["report:sources"], hidden: [] };
    const first = renderPage();
    await screen.findByText("Activity Report");
    expect(cardTitles()).toEqual(["Activity Report"]);
    first.unmount();
    mockUser = { id: "m2", name: "Manager Two" };
    renderPage();
    await screen.findByText("Lead Source Report");
    expect(cardTitles()).toEqual(["Lead Source Report"]);
  });

  it.each([
    ["Employee", ["crm.workspace.open", "leads.view"]],
    ["Team Lead", ["crm.workspace.open", "leads.view", "dashboard.analytics.view", "dashboard.export"]],
  ])("%s sees the forbidden notice and the directory is never requested", (_role, actions) => {
    mockEntitlement = entitle(actions);
    renderPage();
    expect(screen.getByText("Analytics and Reports is not part of your Sales CRM access")).toBeInTheDocument();
    expect(mockDirectory).not.toHaveBeenCalled();
  });
});
