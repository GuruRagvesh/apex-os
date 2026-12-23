import type * as React from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { chooseOption, getSelect } from "@apex/shared-ui/testing/select-helpers";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ReportPage from "../components/ReportPage";
import { defaultFilters, filterErrors, requestFilters, sameFilters, stageRangeOf } from "../lib/lead-reports";

/** The six lead reports (2026-12-08): Build Report, filters, stale results, popups, duplicate actions and the absence of explanatory copy. */

const replace = jest.fn();
const mockDownload = jest.fn();
jest.mock("../lib/table-export", () => ({ ...jest.requireActual("../lib/table-export"), downloadTable: (...a: unknown[]) => mockDownload(...a) }));
const mockOptions = jest.fn();
const mockBuild = jest.fn();
const mockRecords = jest.fn();
const mockPreview = jest.fn();
const mockMerge = jest.fn();
const mockDelete = jest.fn();
const mockExport = jest.fn();
let mockEntitlement: any = null;

jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmLeadReportsApi: {
    options: (...a: unknown[]) => mockOptions(...a),
    build: (...a: unknown[]) => mockBuild(...a),
    records: (...a: unknown[]) => mockRecords(...a),
    mergePreview: (...a: unknown[]) => mockPreview(...a),
    merge: (...a: unknown[]) => mockMerge(...a),
    deleteLeads: (...a: unknown[]) => mockDelete(...a),
    exportDuplicates: (...a: unknown[]) => mockExport(...a),
  },
  salesCrmTeamDashboardApi: { options: jest.fn(), report: jest.fn() },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: mockEntitlement }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "Asha Rao" } }),
}));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), replace }),
  usePathname: () => "/sales-crm/analytics/reports/x",
  useSearchParams: () => new URLSearchParams(),
}));

const MANAGER = ["crm.workspace.open", "leads.view", "dashboard.analytics.view", "dashboard.reports.view", "dashboard.export"];
const entitle = (actions: string[]) => ({ hasWorkspaceAccess: true, actions, scope: { level: "TEAM", overridden: false } });
const OPTIONS = {
  scopeLevel: "TEAM",
  people: [{ id: "u2", name: "Mona" }, { id: "u3", name: "Ravi" }],
  stages: ["Created", "Cold", "Level 1"],
  sources: ["Referral", "Website"],
  activityTypes: ["Call", "Follow-up", "Meeting"],
  otherActivityTypes: ["Proposal"],
  datePresets: [],
  capabilities: { merge: false, delete: false, export: true },
  email: { available: false },
};
const base = (report: string) => ({ report, builtAt: "2026-12-08T06:30:00.000Z", scopeLevel: "TEAM", applied: { created: "All time", activity: "All time", timezone: "Asia/Kolkata" } });
const FOLLOW_UP = {
  ...base("follow-up-analysis"),
  rows: [{ personId: "u2", name: "Mona", totalLeads: 4, leadsWithActivity: 2, activities: 7, leadsContactedByEmail: null, emails: null, notContacted: 1 }],
  totals: { totalLeads: 4, leadsWithActivity: 2, activities: 7, leadsContactedByEmail: null, emails: null, notContacted: 1 },
  email: { available: false },
};
const page = { total: 1, offset: 0, pageSize: 100 };

const renderUi = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>{ui}</QueryClientProvider>);
const build = () => screen.getByRole("button", { name: /Build Report|Building/ });
const headers = (scope: HTMLElement = document.body) => within(scope).getAllByRole("columnheader").map((th) => th.textContent);
const openMulti = async (user: ReturnType<typeof userEvent.setup>, label: string) => {
  await waitFor(() => expect(screen.getByRole("button", { name: new RegExp(`^${label}`) })).toBeEnabled());
  await user.click(screen.getByRole("button", { name: new RegExp(`^${label}`) }));
  return screen.getByRole("group", { name: label });
};

beforeEach(() => {
  jest.clearAllMocks();
  mockEntitlement = entitle(MANAGER);
  mockOptions.mockResolvedValue(OPTIONS);
  mockBuild.mockResolvedValue(FOLLOW_UP);
});

describe("lead report filters (pure)", () => {
  it("defaults build without any selection: All time, Not Contacted, Company, person view", () => {
    expect(defaultFilters("follow-up-analysis")).toEqual({ created: { preset: "all-time" }, activity: { preset: "all-time" } });
    expect(defaultFilters("leads-no-contact")).toMatchObject({ status: "not-contacted", sort: "asc" });
    // Lead Stage Change Report (2026-12-09): Date Range This month, Lead Created All time, most changes first, no By Person / By Stage switch.
    expect(defaultFilters("stage-changes")).toEqual({ activity: { preset: "all-time" }, created: { preset: "all-time" }, sort: "desc" });
    expect(defaultFilters("duplicates")).toEqual({ field: "poc" });
    expect(filterErrors("sources", defaultFilters("sources"))).toEqual({});
  });

  it("Stage From → To covers every stage between the lowest From and the highest To", () => {
    expect(stageRangeOf(["Cold"], ["Level 2"])).toEqual(["Cold", "Level 0", "Level 0(A)", "Level 1", "Level 1(A)", "Level 2"]);
    expect(stageRangeOf(["Level 1", "Cold"], ["Level 0", "Level 2"])).toEqual(["Cold", "Level 0", "Level 0(A)", "Level 1", "Level 1(A)", "Level 2"]);
    expect(stageRangeOf(undefined, ["Cold"])).toEqual(["Created", "Cold"]);
    expect(stageRangeOf(["Hold"], undefined)).toEqual(["Hold", "Closed", "Invalid"]);
    expect(stageRangeOf(undefined, undefined)).toBeNull();
    expect(filterErrors("stage-changes", { ...defaultFilters("stage-changes"), stageFrom: ["Level 3"], stageTo: ["Cold"] })).toEqual({ stageRange: "To must not be before From" });
    expect(requestFilters("stage-changes", { ...defaultFilters("stage-changes"), stageFrom: ["Cold"], stageTo: ["Level 2"] })).toEqual({
      activity: { preset: "all-time" }, created: { preset: "all-time" }, sort: "desc", stageFrom: ["Cold"], stageTo: ["Level 2"],
    });
  });

  it("validates dates and empty selections without touching other filters", () => {
    const filters = { ...defaultFilters("leads-no-contact"), created: { preset: "custom", from: "2026-12-08", to: "2026-12-01" }, ownerIds: [] };
    expect(filterErrors("leads-no-contact", filters)).toEqual({ created: "From must not be later than To", ownerIds: "Choose at least one" });
    expect(filterErrors("leads-no-contact", { ...filters, created: { preset: "date", date: "2026-02-30" }, ownerIds: ["u2"] })).toEqual({ created: "Choose a date" });
  });

  it("requests only the report's own filters, in a stable order, so equal choices are one request", () => {
    expect(requestFilters("sources", { sources: ["Website", "Referral"], personIds: ["u2"], leadName: "  asha " } as any)).toEqual({ sources: ["Referral", "Website"], leadName: "asha" });
    expect(sameFilters("stage-changes", { view: "person", ownerIds: ["b", "a"] }, { view: "stage", ownerIds: ["a", "b"] })).toBe(true);
  });
});

describe("Sales Reports for everyone (23 Dec 2026)", () => {
  const EMPLOYEE = ["crm.workspace.open", "leads.view", "dashboard.reports.view"];
  const note = "This report shows only your own leads and work.";

  it("an Employee with nobody under them builds the report, is told it is their own work, and has no Download or Share", async () => {
    const user = userEvent.setup();
    mockEntitlement = entitle(EMPLOYEE);
    mockOptions.mockResolvedValue({ ...OPTIONS, scopeLevel: "OWN", people: [{ id: "u1", name: "Asha Rao" }], capabilities: { merge: false, delete: false, export: false } });
    renderUi(<ReportPage slug="follow-up-analysis" />);
    expect(await screen.findByText(note)).toBeInTheDocument();
    await user.click(build());
    await screen.findByRole("table");
    expect(screen.queryByRole("button", { name: /^Download/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Share report/ })).not.toBeInTheDocument();
  });

  it("a person with people under them sees no such note, and keeps Download and Share", async () => {
    const user = userEvent.setup();
    renderUi(<ReportPage slug="follow-up-analysis" />);
    await waitFor(() => expect(screen.getByRole("button", { name: /^Person|^Lead Creator|^User|^Name/ })).toBeEnabled());
    await user.click(build());
    await screen.findByRole("table");
    expect(screen.queryByText(note)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Download/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Share report/ })).toBeInTheDocument();
  });
});

describe("Lead Follow-up Analysis by User", () => {
  it("Download saves the built report as shown, its Total row last (22 Dec 2026)", async () => {
    const user = userEvent.setup();
    renderUi(<ReportPage slug="follow-up-analysis" />);
    await user.click(build());
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "Download Lead Follow-up Analysis by User" }));
    await user.click(screen.getByRole("menuitem", { name: "CSV (.csv)" }));
    await waitFor(() => expect(mockDownload).toHaveBeenCalled());
    const [table, format] = mockDownload.mock.calls[0];
    expect(format).toBe("csv");
    expect(table.columns).toEqual(["Name", "Total Leads", "Leads with Activity", "Activities", "Leads Contacted by Email", "Emails", "Total Leads Not Contacted"]);
    expect(table.rows[0][0]).toBe("Mona");
    expect(table.rows[0][1]).toBe(4);
    expect(table.rows.at(-1)[0]).toBe("Total");
  });

  it("builds with the defaults when nothing is changed, and shows the agreed columns without '#' or explanatory copy", async () => {
    const user = userEvent.setup();
    renderUi(<ReportPage slug="follow-up-analysis" />);
    expect(screen.getByRole("heading", { level: 1, name: "Lead Follow-up Analysis by User" })).toBeInTheDocument();
    expect(mockBuild).not.toHaveBeenCalled();
    await user.click(build());
    await screen.findByRole("table");
    expect(mockBuild).toHaveBeenCalledWith("follow-up-analysis", { created: { preset: "all-time" }, activity: { preset: "all-time" }, offset: 0 }, expect.anything());
    expect(headers()).toEqual(["Name", "Total Leads", "Leads with Activity", "Activities", "Leads Contacted by Email", "Emails", "Total Leads Not Contacted"]);
    expect(headers().join(" ")).not.toContain("#");
    // Email sends cannot be confirmed: shown as unavailable, never as a zero.
    expect(screen.getAllByText("Unavailable").length).toBe(4);
    expect(screen.queryByText(/how this report works|definition|this report shows/i)).toBeNull();
  });

  it("a count opens its records in a dialog; Escape closes it and focus returns to the count", async () => {
    const user = userEvent.setup();
    mockRecords.mockResolvedValue({ kind: "activities", ...page, total: 7, records: [{ id: "a1", leadId: "l1", lead: "Asha Rao", activityType: "Call", performedBy: "Ravi", occurredAt: "2026-12-01T05:00:00.000Z" }] });
    renderUi(<ReportPage slug="follow-up-analysis" />);
    await user.click(build());
    await screen.findByRole("table");
    const count = screen.getByRole("button", { name: "7 Activities for Mona" });
    await user.click(count);
    const dialog = await screen.findByRole("dialog");
    expect(mockRecords).toHaveBeenCalledWith("follow-up-analysis", { created: { preset: "all-time" }, activity: { preset: "all-time" } }, { metric: "activities", row: "u2", stage: undefined, offset: 0 }, expect.anything());
    expect(await within(dialog).findByText("7 records")).toBeInTheDocument();
    expect(headers(dialog)).toEqual(["Lead Name", "Activity Type", "Performed By", "Activity Date/Time"]);
    expect(within(dialog).getByRole("link", { name: "Asha Rao" })).toHaveAttribute("href", "/sales-crm/leads?leadId=l1");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(count).toHaveFocus());
  });

  it("multi-select: search, Select All, count summary; selections stay after building", async () => {
    const user = userEvent.setup();
    renderUi(<ReportPage slug="follow-up-analysis" />);
    const panel = await openMulti(user, "Activity Type");
    const trigger = screen.getByRole("button", { name: /^Activity Type/ });
    expect(trigger).toHaveTextContent("All");
    await user.click(within(panel).getByRole("checkbox", { name: "Select All" }));
    expect(trigger).toHaveTextContent("None");
    await user.type(within(panel).getByRole("searchbox", { name: "Search Activity Type" }), "call");
    expect(within(panel).getAllByRole("checkbox").map((box) => box.parentElement?.textContent)).toEqual(["Select All", "Call"]);
    await user.click(within(panel).getByRole("checkbox", { name: "Call" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Activity Type" })).toBeNull();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveTextContent("Call");
    await user.click(build());
    await screen.findByRole("table");
    expect(mockBuild).toHaveBeenLastCalledWith("follow-up-analysis", expect.objectContaining({ activityTypes: ["Call"] }), expect.anything());
    expect(trigger).toHaveTextContent("Call");
  });

  it('Activity Type keeps the previous names under "Other": closed until clicked, ticked on their own or together with the types', async () => {
    const user = userEvent.setup();
    renderUi(<ReportPage slug="activity" />);
    const panel = await openMulti(user, "Activity Type");
    const boxes = () => within(panel).getAllByRole("checkbox").map((box) => box.getAttribute("aria-label") ?? box.parentElement?.textContent);
    expect(boxes()).toEqual(["Select All", "Call", "Follow-up", "Meeting", "All of Other"]);
    await user.click(within(panel).getByRole("button", { name: "Other" }));
    expect(boxes().slice(5)).toEqual(["Stage Change", "Add Activity", "Add Follow-up", "Follow-up Done", "Add Requirement", "Add Note", "Follow-up Edited", "Lead Created", "Lead Edited", "Change Owner", "Requirement Edited", "Leads Merged"]);
    await user.click(within(panel).getByRole("checkbox", { name: "Select All" }));
    await user.click(within(panel).getByRole("checkbox", { name: "Add Note" }));
    expect(within(panel).getByRole("checkbox", { name: "All of Other" })).toBePartiallyChecked();
    await user.click(build());
    await waitFor(() => expect(mockBuild).toHaveBeenLastCalledWith("activity", expect.objectContaining({ activityKinds: ["note"] }), expect.anything()));
    expect(mockBuild.mock.calls.at(-1)![1]).not.toHaveProperty("activityTypes");
    await openMulti(user, "Activity Type");
    await user.click(screen.getByRole("checkbox", { name: "Call" }));
    await user.click(build());
    await waitFor(() => expect(mockBuild).toHaveBeenLastCalledWith("activity", expect.objectContaining({ activityTypes: ["Call"], activityKinds: ["note"] }), expect.anything()));
  });

  it("an empty selection blocks the build and keeps every other choice", async () => {
    const user = userEvent.setup();
    renderUi(<ReportPage slug="follow-up-analysis" />);
    const stage = await openMulti(user, "Stage");
    await user.click(within(stage).getByRole("checkbox", { name: "Cold" }));
    await user.keyboard("{Escape}");
    const person = await openMulti(user, "Person");
    await user.click(within(person).getByRole("checkbox", { name: "Select All" }));
    await user.keyboard("{Escape}");
    await user.click(build());
    expect(await screen.findByText("Choose at least one")).toBeInTheDocument();
    expect(mockBuild).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /^Stage/ })).toHaveTextContent("2 selected");
  });

  it("an invalid custom range shows its message and nothing is built", async () => {
    const user = userEvent.setup();
    renderUi(<ReportPage slug="follow-up-analysis" />);
    chooseOption(getSelect("Leads Created"), "Custom range");
    await user.click(build());
    expect(await screen.findByText("Choose From and To dates")).toBeInTheDocument();
    expect(mockBuild).not.toHaveBeenCalled();
    expect(getSelect("Activity Time")).toHaveTextContent("All time");
  });

  it("never shows the previous result as the answer to changed filters", async () => {
    const user = userEvent.setup();
    renderUi(<ReportPage slug="follow-up-analysis" />);
    await user.click(build());
    await screen.findByRole("table");
    chooseOption(getSelect("Leads Created"), "Today");
    expect(screen.getByText("Filters changed. Build Report to update.")).toBeInTheDocument();
    let resolve!: (value: unknown) => void;
    mockBuild.mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    await user.click(build());
    await waitFor(() => expect(screen.queryByRole("table")).toBeNull());
    expect(screen.getByText("Building report…")).toBeInTheDocument();
    await act(async () => resolve({ ...FOLLOW_UP, applied: { ...FOLLOW_UP.applied, created: "Today · 2026-12-08" } }));
    await screen.findByRole("table"); // the new result is shown once it arrives
    expect(screen.queryByText(/Leads Created:|Built /)).toBeNull(); // owner 2026-12-09: no summary line of the applied filters
    expect(screen.queryByText("Filters changed. Build Report to update.")).toBeNull();
  });
});

describe("Lead Stage Change Report", () => {
  const RESULT = {
    rows: [
      { key: "u2", label: "Mona", leads: 2, changes: 3, created: 1, stages: [{ stage: "Cold", count: 2 }, { stage: "Level 1", count: 1 }] },
      { key: "u3", label: "Ravi", leads: 0, changes: 0, created: 0, stages: [] },
    ],
    totals: { leads: 2, changes: 3, created: 1, stages: [{ stage: "Cold", count: 2 }, { stage: "Level 1", count: 1 }] },
  };

  it("builds one row per lead owner with Lead, Total Stage Change, Created and only the stages that have changes", async () => {
    const user = userEvent.setup();
    mockBuild.mockResolvedValue({ ...base("stage-changes"), ...RESULT });
    renderUi(<ReportPage slug="stage-changes" />);
    expect(screen.getByRole("heading", { level: 1, name: "Lead Stage Change Report" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /By Person|By Stage/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Date Range: All time" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Date Range: All time" }));
    expect(within(screen.getByRole("listbox", { name: "Date Range choices" })).getAllByRole("option").map((o) => o.textContent)).toEqual(["All time", "Today", "Yesterday", "This week", "This month", "Last month", "This quarter", "This year", "Last year", "Custom range"]);
    await user.keyboard("{Escape}");
    await user.click(build());
    const table = await screen.findByRole("table");
    expect(headers(table)).toEqual(["Lead Owner", "Lead", "Total Stage Change", "Created Action", "Stages"]);
    const mona = within(table).getByText("Mona").closest("tr")!;
    expect(within(mona).getByRole("button", { name: "2 changes to Cold for Mona" })).toBeInTheDocument();
    expect(within(mona).queryByText("Level 0")).toBeNull(); // a stage without changes is not shown
    expect(within(within(table).getByText("Ravi").closest("tr")!).queryAllByRole("button", { name: /changes to/ })).toHaveLength(0);
    expect(mockBuild).toHaveBeenLastCalledWith("stage-changes", { activity: { preset: "all-time" }, created: { preset: "all-time" }, sort: "desc", offset: 0 }, expect.anything());
    mockRecords.mockResolvedValue({ kind: "stage-changes", ...page, total: 2, records: [] });
    await user.click(within(mona).getByRole("button", { name: "2 changes to Cold for Mona" }));
    expect(mockRecords).toHaveBeenCalledWith("stage-changes", expect.anything(), expect.objectContaining({ metric: "stage", row: "u2", stage: "Cold" }), expect.anything());
  });

  it("Lead Stage opens one pop-up with both From and To lists; Build Report sends the ticks", async () => {
    const user = userEvent.setup();
    mockBuild.mockResolvedValue({ ...base("stage-changes"), ...RESULT });
    renderUi(<ReportPage slug="stage-changes" />);
    await user.click(await screen.findByRole("button", { name: "Lead Stage: Any stage" }));
    const panel = screen.getByRole("dialog", { name: "Lead Stage From → To" });
    expect(within(panel).getByText("Stage From")).toBeInTheDocument();
    expect(within(panel).getByText("Stage To")).toBeInTheDocument();
    await user.click(within(panel).getByRole("checkbox", { name: "From: Level 1" }));
    await user.click(within(panel).getByRole("checkbox", { name: "From: Cold" }));
    await user.click(within(panel).getByRole("checkbox", { name: "To: Level 2" }));
    expect(within(panel).getByRole("checkbox", { name: "From: any stage" })).not.toBeChecked();
    await user.click(within(panel).getByRole("button", { name: "Done" }));
    expect(screen.getByRole("button", { name: "Lead Stage: Cold, Level 1 → Level 2" })).toBeInTheDocument();
    expect(mockBuild).not.toHaveBeenCalled(); // the data is fetched only by Build Report
    await user.click(build());
    await waitFor(() => expect(mockBuild).toHaveBeenLastCalledWith("stage-changes", expect.objectContaining({ stageFrom: ["Cold", "Level 1"], stageTo: ["Level 2"] }), expect.anything()));
  });

  it("choosing Custom opens the two-month calendar straight away: the first click is From, the second is To", async () => {
    const user = userEvent.setup();
    mockBuild.mockResolvedValue({ ...base("stage-changes"), ...RESULT });
    renderUi(<ReportPage slug="stage-changes" />);
    await user.click(screen.getByRole("button", { name: "Date Range: All time" }));
    await user.click(screen.getByRole("option", { name: "Custom range" }));
    const calendar = screen.getByRole("dialog", { name: "Date Range calendar" });
    expect(within(calendar).getAllByRole("grid")).toHaveLength(2);
    const now = new Date();
    const long = (day: number) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric" }).format(new Date(now.getFullYear(), now.getMonth(), day));
    const key = (day: number) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    await user.click(within(calendar).getByRole("button", { name: long(3) }));
    await user.click(within(calendar).getByRole("button", { name: long(20) }));
    expect(screen.queryByRole("dialog", { name: "Date Range calendar" })).toBeNull();
    expect(screen.getByRole("button", { name: new RegExp(`^Date Range: 3 `) })).toBeInTheDocument(); // the chosen dates show in the control
    await user.click(build());
    await screen.findByRole("table");
    expect(mockBuild).toHaveBeenLastCalledWith("stage-changes", expect.objectContaining({ activity: { preset: "custom", from: key(3), to: key(20) } }), expect.anything());
  });
});

describe("Leads with No Contact", () => {
  it("shows Not Contacted by default with labelled stage dates and opens the counts", async () => {
    const user = userEvent.setup();
    mockBuild.mockResolvedValue({
      ...base("leads-no-contact"), ...page, status: "not-contacted", counts: { notContacted: 1, contacted: 3, all: 4 },
      records: [{ leadId: "l9", lead: "POC not recorded", status: "Not Contacted", stage: "Cold", lastStageChangeAt: "2026-12-02T05:00:00.000Z", lastActivityAt: null, source: "Website" }],
    });
    renderUi(<ReportPage slug="leads-no-contact" />);
    expect(getSelect("Status")).toHaveTextContent("Not Contacted");
    expect(screen.queryByText("Activity Time")).toBeNull();
    await user.click(build());
    const table = await screen.findByRole("table");
    expect(headers(table)).toEqual(["Lead Name", "Status", "Stage", "Source"]);
    expect(within(table).getByText(/Stage changed:/)).toBeInTheDocument();
    expect(within(table).getByText("Activity added: —")).toBeInTheDocument();
    mockRecords.mockResolvedValue({ kind: "leads", ...page, total: 3, records: [] });
    await user.click(screen.getByRole("button", { name: "3 leads contacted" }));
    expect(mockRecords).toHaveBeenCalledWith("leads-no-contact", expect.objectContaining({ status: "not-contacted" }), expect.objectContaining({ metric: "contacted" }), expect.anything());
  });
});

describe("Duplicate Leads Report", () => {
  const GROUPS = { ...base("duplicates"), ...page, field: "poc", fieldLabel: "Lead Name (POC + Company)", totals: { groups: 1, leads: 2 }, records: [{ groupId: "g1", value: "Acme", restricted: false, count: 2 }] };
  const GROUP = {
    kind: "duplicate-group", groupId: "g1", field: "poc", fieldLabel: "Lead Name (POC + Company)", value: "Acme", count: 2,
    records: [
      { leadId: "l1", lead: "Asha Rao", company: "Acme", owner: "Mona", stage: "Cold", createdAt: "2026-11-01T05:00:00.000Z", matchingValue: "Acme" },
      { leadId: "l2", lead: "POC not recorded", company: "acme", owner: "Ravi", stage: "Created", createdAt: "2026-11-05T05:00:00.000Z", matchingValue: "acme" },
    ],
  };

  it("chooses the field, builds, and offers no Merge or Delete to a Manager", async () => {
    const user = userEvent.setup();
    mockBuild.mockResolvedValue({ ...GROUPS, field: "phone", fieldLabel: "Phone Number", records: [{ groupId: "g1", value: "Restricted", restricted: true, count: 2 }] });
    renderUi(<ReportPage slug="duplicates" />);
    expect(screen.getByRole("heading", { level: 1, name: "Duplicate Leads Report" })).toBeInTheDocument();
    chooseOption(getSelect("Select Lead Field"), "Phone Number");
    await waitFor(() => expect(mockOptions).toHaveBeenCalled());
    await user.click(build());
    await screen.findByRole("table");
    expect(mockBuild).toHaveBeenCalledWith("duplicates", { field: "phone", offset: 0 }, expect.anything());
    expect(headers()).toEqual(["Phone Number", "Number of Duplicates"]);
    expect(screen.getByText("Restricted")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Merge" })).toBeNull();
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeInTheDocument();
  });

  it("Admin: merge needs a kept lead and a preview before it can be confirmed; delete confirms the named leads", async () => {
    const user = userEvent.setup();
    mockOptions.mockResolvedValue({ ...OPTIONS, capabilities: { merge: true, delete: true, export: true } });
    mockBuild.mockResolvedValue(GROUPS);
    mockRecords.mockResolvedValue(GROUP);
    mockPreview.mockResolvedValue({
      survivor: { leadId: "l1", lead: "Asha Rao", company: "Acme" }, merged: [], blocked: null,
      conflicts: [{ field: "Lead Owner", kept: "Mona", differing: [{ leadId: "l2", lead: "POC not recorded", value: "Ravi" }] }],
      retained: { activities: 4, followups: 1, notes: 0, requirements: 0, deals: 0 },
    });
    mockMerge.mockResolvedValue({ survivorId: "l1", mergedIds: ["l2"], moved: {} });
    renderUi(<ReportPage slug="duplicates" />);
    await waitFor(() => expect(mockOptions).toHaveBeenCalled());
    await user.click(build());
    await screen.findByRole("table");
    expect(headers()).toEqual(["Lead Name (POC + Company)", "Number of Duplicates", "Actions"]);
    await user.click(await screen.findByRole("button", { name: "Merge" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText("Asha Rao");
    expect(within(dialog).getByRole("button", { name: "Preview merge" })).toBeDisabled();
    await user.click(within(dialog).getByRole("radio", { name: "Keep Asha Rao" }));
    expect(within(dialog).getByRole("checkbox", { name: "Merge POC not recorded" })).toBeChecked();
    await user.click(within(dialog).getByRole("button", { name: "Preview merge" }));
    expect(await within(dialog).findByText(/Moves 4 activities, 1 follow-ups/)).toBeInTheDocument();
    expect(within(dialog).getAllByText("Ravi").length).toBeGreaterThan(0);
    expect(mockMerge).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Confirm merge" }));
    expect(mockMerge).toHaveBeenCalledWith({ field: "poc", key: "g1", survivorId: "l1", mergeIds: ["l2"] });
    expect(await screen.findByText("1 lead merged into Asha Rao.")).toBeInTheDocument();

    mockDelete.mockResolvedValue({ deleted: ["l2"] });
    await user.click(await screen.findByRole("button", { name: "Delete" }));
    const del = await screen.findByRole("dialog");
    await within(del).findByText("Asha Rao");
    expect(within(del).getByRole("button", { name: "Delete" })).toBeDisabled();
    await user.click(within(del).getByRole("checkbox", { name: "Select POC not recorded" }));
    await user.click(within(del).getByRole("button", { name: "Delete" }));
    expect(within(del).getByText("Delete these leads?")).toBeInTheDocument();
    expect(mockDelete).not.toHaveBeenCalled();
    await user.click(within(del).getByRole("button", { name: "Delete 1 lead" }));
    expect(mockDelete).toHaveBeenCalledWith({ field: "poc", key: "g1", leadIds: ["l2"] });
  });
});

describe("Leads with Incomplete Information and Lead Source Report", () => {
  it("lists every missing field with the owner, created date and time, last activity and source; filters by data fields", async () => {
    const user = userEvent.setup();
    mockBuild.mockResolvedValue({ ...base("leads-no-information"), ...page, totals: { leads: 1 }, records: [{ leadId: "l3", lead: "POC not recorded", createdAt: "2026-12-01T05:00:00.000Z", missing: ["Phone", "Lead Source", "Designation"], owner: "Mona", lastActivity: { type: "Call", at: "2026-12-02T05:00:00.000Z" }, source: "Website" }] });
    renderUi(<ReportPage slug="leads-no-information" />);
    expect(screen.getByRole("heading", { level: 1, name: "Leads with Incomplete Information" })).toBeInTheDocument();
    await user.click(build());
    const table = await screen.findByRole("table");
    expect(headers(table)).toEqual(["Lead Name", "Lead Owner", "Lead Created At", "Missing Data Fields", "Last Activity", "Source"]);
    for (const field of ["Phone", "Lead Source", "Designation"]) expect(within(table).getByText(field)).toBeInTheDocument();
    expect(within(table).getByText("Call")).toBeInTheDocument();
    expect(within(table).getByText("Website")).toBeInTheDocument();
    expect(within(table).getByText(/1 Dec 2026, 10:30/)).toBeInTheDocument();
    for (const label of ["Date Range", "Created At", "Data Fields", "Lead Owner", "Source", "Sort Order"]) expect(screen.getAllByText(label, { selector: "label, span" }).length).toBeGreaterThan(0);
    expect(mockBuild).toHaveBeenLastCalledWith("leads-no-information", { activity: { preset: "all-time" }, created: { preset: "all-time" }, sort: "asc", offset: 0 }, expect.anything());
  });

  it("adds the Stage column of stage/count pairs when Stage is applied, each opening that source and stage", async () => {
    const user = userEvent.setup();
    mockBuild.mockResolvedValue({ ...base("sources"), stageApplied: true, detail: null, totals: { distinctLeads: 3, multiSourceLeads: 1 }, rows: [{ key: "website", source: "Website", totalLeads: 3, stages: [{ stage: "Cold", leads: 2 }, { stage: "Level 1", leads: 0 }] }] });
    mockRecords.mockResolvedValue({ kind: "lead-detail", ...page, total: 2, records: [] });
    renderUi(<ReportPage slug="sources" />);
    await user.click(build());
    const table = await screen.findByRole("table");
    expect(headers(table)).toEqual(["Lead Source", "Total Leads", "Stage"]);
    await user.click(within(table).getByRole("button", { name: "2 Cold leads from Website" }));
    expect(mockRecords).toHaveBeenCalledWith("sources", expect.anything(), expect.objectContaining({ metric: "source-stage", row: "website", stage: "Cold" }), expect.anything());
  });

  it("the retired Lead Stage Analysis address moves to the Lead Stage Change Report", () => {
    renderUi(<ReportPage slug="lead-stages" />);
    expect(replace).toHaveBeenCalledWith("/sales-crm/analytics/reports/stage-changes");
  });

  it("refuses a person without the reports action and requests nothing", () => {
    mockEntitlement = entitle(["crm.workspace.open", "dashboard.analytics.view"]);
    renderUi(<ReportPage slug="sources" />);
    expect(screen.getByText("This report is not part of your Sales CRM access")).toBeInTheDocument();
    expect(mockOptions).not.toHaveBeenCalled();
  });
});

describe("Contact Report", () => {
  const record = { leadId: "l1", lead: "Asha Rao", owner: "Bo Owner", createdAt: "2026-11-10T04:30:00.000Z", stage: "Level 1", lastActivity: { type: "Stage Change (Created) → Level 1", at: "2026-12-05T06:30:00.000Z" }, firstActivity: { type: "Stage Change (Created) → Cold", at: "2026-11-11T04:30:00.000Z" }, timeToFirstContact: "1d 0h" };
  const result = (view: "first" | "last") => ({ ...base("first-contact"), view, totals: { leads: 1, averageMs: 86_400_000, average: "1d 0h" }, owners: [{ key: "u2", label: "Bo Owner", leads: 1, averageMs: 86_400_000, average: "1d 0h" }], records: [record], total: 1, offset: 0, pageSize: 100 });
  const headers = (index = 0) => within(screen.getAllByRole("table")[index]).getAllByRole("columnheader").map((h) => h.textContent);

  it("starts on First Contact with every stage ticked; First Activity, its time and an owner average table; the switch shows Last Contact", async () => {
    const user = userEvent.setup();
    mockBuild.mockImplementation((_slug: string, filters: any) => Promise.resolve(result(filters.contact)));
    renderUi(<ReportPage slug="first-contact" />);
    expect(screen.getByRole("button", { name: "First Contact" })).toHaveAttribute("aria-pressed", "true");
    await user.click(build());
    await screen.findAllByRole("table");
    const sent = mockBuild.mock.calls.at(-1)![1];
    expect(sent.contact).toBe("first");
    expect(sent.stages).toEqual(expect.arrayContaining(["Created", "Cold", "Level 1", "Level 6", "Hold", "Closed", "Invalid"]));
    expect(headers()).toEqual(["Lead", "Lead Owner", "Created", "Level", "First Activity", "First Activity Date & Time", "Time to First Contact"]);
    expect(screen.getByText("Stage Change (Created) → Cold")).toBeInTheDocument();
    // Below the lead list: each owner's average time to first contact, with a Total row.
    expect(headers(1)).toEqual(["Lead Owner", "Leads", "Average Time to First Contact"]);
    const owners = screen.getAllByRole("table")[1];
    expect(within(owners).getAllByText("1d 0h")).toHaveLength(2);
    expect(within(owners).getByText("Total")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Last Contact" }));
    await waitFor(() => expect(mockBuild.mock.calls.at(-1)![1].contact).toBe("last"));
    await waitFor(() => expect(headers()).toEqual(["Lead", "Created At", "Last Activity Date & Time", "Last Activity", "Level", "Lead Owner"]));
  });
});

describe('Leads with No Task (lead-report layout, 2026-12-10)', () => {
  it('shows Date Range, Created At, Lead Owner, Stage and Source with Build Report and Reset, then the bordered lead table', async () => {
    const user = userEvent.setup();
    mockBuild.mockResolvedValue({ ...base('leads-no-task'), totals: { leads: 1 }, records: [{ key: 'u2', label: 'Bo Owner', leads: 3, createdAt: '2026-12-01T04:30:00.000Z', lastActivity: { type: 'Lead Created', at: '2026-12-01T04:30:00.000Z' } }], total: 1, offset: 0, pageSize: 100 });
    renderUi(<ReportPage slug="leads-no-task" />);
    expect(screen.getByRole('button', { name: 'Date Range: All time' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Created At: All time' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeInTheDocument();
    await user.click(build());
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Person', 'Number of Leads with No Task']);
    expect(within(table).getByText('Bo Owner')).toBeInTheDocument();
    expect(within(table).queryByText('Lead Created')).not.toBeInTheDocument();
    mockRecords.mockResolvedValue({ kind: 'leads', total: 0, offset: 0, pageSize: 100, records: [] });
    await user.click(within(table).getByRole('button', { name: /leads with no task for Bo Owner/ }));
    await waitFor(() => expect(mockRecords).toHaveBeenCalledWith('leads-no-task', expect.anything(), expect.objectContaining({ metric: 'leads', row: 'u2' }), expect.anything()));
    expect(mockBuild).toHaveBeenLastCalledWith('leads-no-task', expect.objectContaining({ activity: { preset: 'all-time' }, created: { preset: 'all-time' } }), expect.anything());
  });
});

describe('Activity Report (lead-report layout, 2026-12-10)', () => {
  it('has the six filters in the header, the cards inside the header, and one row per user', async () => {
    const user = userEvent.setup();
    mockBuild.mockResolvedValue({ ...base('activity'), kinds: ['stage-change', 'activity'], totals: { activities: 6, leads: 2, created: 4, stages: [{ stage: 'Cold', count: 2 }] },
      records: [{ key: 'u2', label: 'Bo Owner', leads: 1, activities: 3, created: 1, stages: [{ stage: 'Cold', count: 1 }], createdAt: '2026-12-01T04:30:00.000Z', lastActivity: { type: 'Add Requirement', at: '2027-01-06T04:30:00.000Z' } }], total: 1, offset: 0, pageSize: 100 });
    renderUi(<ReportPage slug="activity" />);
    expect(screen.getByRole('button', { name: 'Date Range: All time' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Created At: All time' })).toBeInTheDocument();
    for (const label of ['Activity Type', 'Lead Owner', 'Stage', 'Source']) expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    await user.click(build());
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['User', 'Unique Lead', 'Total Activity', 'Created Actions', 'Last Activity', 'Stages']);
    expect(within(table).getByText('Bo Owner')).toBeInTheDocument();
    expect(within(table).getByText('Add Requirement')).toBeInTheDocument();
    // Total row: unique leads, every activity and the work at Created, for everyone shown.
    expect(within(table).getByRole('button', { name: /activities for everyone/ })).toHaveTextContent('6');
    expect(within(table).getByRole('button', { name: /leads for everyone/ })).toHaveTextContent('2');
    expect(within(table).getByRole('button', { name: /activities at Created for everyone/ })).toHaveTextContent('4');
    const cards = screen.getByRole('region', { name: 'Activity totals' });
    expect(screen.getByTestId('report-hero')).toContainElement(cards);
    expect(within(cards).getByRole('button', { name: /Activities: 6/ })).toBeInTheDocument();
    expect(within(cards).getByRole('button', { name: /Leads: 2/ })).toBeInTheDocument();
    mockRecords.mockResolvedValue({ kind: 'activities', total: 0, offset: 0, pageSize: 100, records: [] });
    await user.click(within(table).getByRole('button', { name: /activities for Bo Owner/ }));
    await waitFor(() => expect(mockRecords).toHaveBeenCalledWith('activity', expect.anything(), expect.objectContaining({ metric: 'all', row: 'u2' }), expect.anything()));
    await user.keyboard('{Escape}');
    await user.click(within(table).getByRole('button', { name: /activities at Created for Bo Owner/ }));
    await waitFor(() => expect(mockRecords).toHaveBeenCalledWith('activity', expect.anything(), expect.objectContaining({ metric: 'created', row: 'u2' }), expect.anything()));
  });

  it('Activity Type offers the same list as the other reports and sends the types picked', async () => {
    const user = userEvent.setup();
    renderUi(<ReportPage slug="activity" />);
    const panel = await openMulti(user, 'Activity Type');
    expect(within(panel).getAllByRole('checkbox').map((box) => box.parentElement?.textContent)).toEqual(['Select All', 'Call', 'Follow-up', 'Meeting', 'Other']);
    await user.click(within(panel).getByRole('checkbox', { name: 'Select All' }));
    await user.click(within(panel).getByRole('checkbox', { name: 'Meeting' }));
    await user.keyboard('{Escape}');
    await user.click(build());
    await waitFor(() => expect(mockBuild).toHaveBeenLastCalledWith('activity', expect.objectContaining({ activityTypes: ['Meeting'] }), expect.anything()));
  });
});

describe('New Lead Addition Report (lead-report layout, 2026-12-10)', () => {
  it('has Created At (Today by default), Lead Owner, Stage and Source, no creator chart, and the lead table', async () => {
    const user = userEvent.setup();
    mockBuild.mockResolvedValue({ ...base('new-leads'), totals: { leads: 1 }, records: [{ leadId: 'l1', lead: 'Neha', company: 'Acme', createdAt: '2026-12-10T04:30:00.000Z', createdBy: 'Bo Owner', stage: 'Created', source: 'Website' }], total: 1, offset: 0, pageSize: 100 });
    renderUi(<ReportPage slug="new-leads" />);
    expect(screen.getByRole('button', { name: 'Created At: Today' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Date Range/ })).toBeNull();
    for (const label of ['Lead Owner', 'Stage', 'Source']) expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    await user.click(build());
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Lead', 'Company', 'Created At', 'Created By', 'Stage', 'Source']);
    expect(within(table).getByText('Acme')).toBeInTheDocument();
    expect(screen.queryByText('By creator')).toBeNull();
    expect(mockBuild).toHaveBeenLastCalledWith('new-leads', expect.objectContaining({ created: { preset: 'today' } }), expect.anything());
  });
});

describe('empty report tables (owner 2026-12-10)', () => {
  it('New Lead Addition with no leads today still shows its columns, with the message under them', async () => {
    const user = userEvent.setup();
    mockBuild.mockResolvedValue({ ...base('new-leads'), totals: { leads: 0 }, records: [], total: 0, offset: 0, pageSize: 100 });
    renderUi(<ReportPage slug="new-leads" />);
    await user.click(build());
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Lead', 'Company', 'Created At', 'Created By', 'Stage', 'Source']);
    expect(within(table).getByText('No leads were added in this period.')).toBeInTheDocument();
  });
});
