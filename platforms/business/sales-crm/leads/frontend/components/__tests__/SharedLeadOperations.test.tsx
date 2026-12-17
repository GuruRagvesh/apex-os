import { readFileSync } from "fs";
import { join } from "path";
import { fireEvent, screen } from "@testing-library/react";
import LeadInfoPanel from "../LeadInfoPanel";
import LeadTabs from "../LeadTabs";
import FollowupTab from "../FollowupTab";
import RequirementTab from "../RequirementTab";
import { mapBackendLead } from "../../api/lead-adapter";
import { getSelect } from "../../__tests__/select-helpers";
import { leadSummaryFilters } from "../../api/lead-calculations";
import { OWNER_ACTIONS, api, followupRow, followupsApi, makeLead, renderWithQuery as render } from "../../__tests__/test-utils";

/**
 * Shared-lead operational access in the lead screen: the server's per-operation capabilities decide which add buttons show;
 * stage, details and owner controls stay with canChangeStage / canEdit; contact data stays masked.
 */

const mockApi = api();
const mockFollowups = followupsApi();
let mockActions: string[] = OWNER_ACTIONS;
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmLeadsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  salesCrmFollowupsApi: new Proxy({}, { get: (_t, key: string) => (mockFollowups as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u9", name: "Priya Colleague", role: "EMPLOYEE" } }),
}));
jest.mock("next/navigation", () => ({ useSearchParams: () => ({ get: () => null }) }));
// The activity list is its own component; here it only reports whether the tab handed it the add handler.
jest.mock("../ActivityTab", () => ({ __esModule: true, default: ({ onAddActivity }: { onAddActivity?: unknown }) => <div data-testid="activity-tab">{onAddActivity ? "can-add-activity" : "no-add-activity"}</div> }));
jest.mock("../CommunicationHistory", () => ({ __esModule: true, default: () => <div data-testid="comm-history" /> }));

const SECRET_EMAIL = "asha@acme.test";
const SECRET_PHONE = "+919000000001";

/** A lead in the viewer's operational scope that someone else owns, as the server sends it (contact already removed). */
const colleagueLead = (caps: Partial<Record<"canAddActivity" | "canManageFollowups" | "canAddRequirement", boolean>> = {}) => makeLead({
  leadOwner: "u1",
  email: "",
  phone: "",
  access: { canViewContact: false, canEdit: false, isFormerOwner: false, isReadOnly: true, canChangeStage: false, canAddActivity: false, canManageFollowups: false, canAddRequirement: false, ...caps },
});

beforeEach(() => { jest.clearAllMocks(); mockActions = OWNER_ACTIONS; mockFollowups.list.mockResolvedValue([followupRow({ createdBy: { id: "u1", name: "Omar Owner" } })]); });

describe("shared lead: lead panel", () => {
  it("a shared non-owner gets Add Activity only, but no note, message, call, stage or owner operation", () => {
    render(<LeadInfoPanel lead={colleagueLead({ canAddActivity: true })} onUpdate={jest.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /More/ }));
    expect(screen.getByRole("button", { name: /Add Activity/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add Note/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Message \(logged only\)/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Message$/ })).toBeDisabled(); // hand-off only, contacts hidden
    expect(screen.queryByRole("button", { name: /Log Call/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Change Stage/ })).not.toBeInTheDocument();
    // The stage drop-down has no label of its own; its trigger is named by the stage it shows.
    expect(getSelect("Cold").disabled).toBe(true);
    expect(screen.queryByLabelText("Lead owner")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("only its owner or an admin can change its stage or details");
  });

  it("keeps contact data masked: the ****** placeholder, and no email or phone anywhere in the page", () => {
    const { container } = render(<LeadInfoPanel lead={colleagueLead({ canAddActivity: true, canManageFollowups: true, canAddRequirement: true })} onUpdate={jest.fn()} />);
    expect(screen.getAllByText("******").length).toBeGreaterThanOrEqual(2);
    expect(container.innerHTML).not.toContain(SECRET_EMAIL);
    expect(container.innerHTML).not.toContain(SECRET_PHONE);
    expect(container.querySelector('a[href^="tel:"], a[href^="mailto:"]')).toBeNull();
  });

  it("holding leads.update does not give a non-owner the stage change while canChangeStage is false", () => {
    mockActions = [...OWNER_ACTIONS, "leads.sensitive.edit"];
    render(<LeadInfoPanel lead={colleagueLead({ canAddActivity: true })} onUpdate={jest.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /More/ }));
    expect(screen.queryByRole("button", { name: /Change Stage/ })).not.toBeInTheDocument();
  });

  it("without any operation capability there is no actions menu and the plain read-only banner", () => {
    render(<LeadInfoPanel lead={colleagueLead()} onUpdate={jest.fn()} />);
    expect(screen.queryByRole("button", { name: /More/ })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("You can read it, but only its owner or an admin can change it.");
  });

  it("uses the narrow server capability without granting the broad activity entitlement", () => {
    mockActions = ["leads.view"];
    render(<LeadInfoPanel lead={colleagueLead({ canAddActivity: true })} onUpdate={jest.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /More/ }));
    expect(screen.getByRole("button", { name: /Add Activity/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Message \(logged only\)|Log Call|Add Note/ })).not.toBeInTheDocument();
  });
});

describe("shared lead: tabs", () => {
  it("Activity tab: the add handler follows canAddActivity, not canEdit", () => {
    const { unmount } = render(<LeadTabs lead={colleagueLead({ canAddActivity: true })} onBack={jest.fn()} onUpdate={jest.fn()} />);
    expect(screen.getByTestId("activity-tab")).toHaveTextContent("can-add-activity");
    unmount();
    render(<LeadTabs lead={colleagueLead()} onBack={jest.fn()} onUpdate={jest.fn()} />);
    expect(screen.getByTestId("activity-tab")).toHaveTextContent("no-add-activity");
  });

  it("Follow-up tab: a non-owner with canManageFollowups may add and complete, but not edit or delete", async () => {
    render(<FollowupTab lead={colleagueLead({ canManageFollowups: true })} onUpdate={jest.fn()} />);
    expect(await screen.findByText("Ring back")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add Follow-up/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Complete/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit|Reschedule|Delete/ })).not.toBeInTheDocument();
  });

  it("Follow-up tab: without canManageFollowups there is no add or complete", async () => {
    render(<FollowupTab lead={colleagueLead({ canAddActivity: true })} onUpdate={jest.fn()} />);
    expect(await screen.findByText("Ring back")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add Follow-up/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Complete/ })).not.toBeInTheDocument();
  });

  it("Requirement tab: the add button follows the narrow canAddRequirement capability", () => {
    const { unmount } = render(<RequirementTab lead={colleagueLead({ canAddRequirement: true })} onUpdate={jest.fn()} />);
    const addRequirement = screen.getByRole("button", { name: /Add Requirement/ });
    expect(addRequirement).toBeInTheDocument();
    expect(addRequirement.className).toContain("ui-btn-primary");
    expect(addRequirement.className).not.toContain("ui-btn-secondary");
    unmount();
    mockActions = ["leads.view"];
    render(<RequirementTab lead={colleagueLead({ canAddRequirement: true })} onUpdate={jest.fn()} />);
    expect(screen.getByRole("button", { name: /Add Requirement/ })).toBeInTheDocument();
  });

  it("the adapter keeps the server's capabilities, and falls back to canEdit for an older server", () => {
    const mapped = mapBackendLead({ id: "l1", ownerId: "u1", company: "Acme", leadStage: "Cold", access: { canViewContact: false, canEdit: false, isFormerOwner: false, isReadOnly: true, canChangeStage: false, canAddActivity: true, canManageFollowups: true, canAddRequirement: false } } as any);
    expect(mapped.access).toMatchObject({ canChangeStage: false, canAddActivity: true, canManageFollowups: true, canAddRequirement: false });
    const legacy = mapBackendLead({ id: "l1", ownerId: "u1", company: "Acme", leadStage: "Cold", access: { canViewContact: true, canEdit: true, isFormerOwner: false, isReadOnly: false } } as any);
    expect(legacy.access).toMatchObject({ canChangeStage: true, canAddActivity: true, canManageFollowups: true, canAddRequirement: true });
  });
});

describe("tab scroll regions", () => {
  const css = readFileSync(join(__dirname, "..", "..", "styles", "leads.module.css"), "utf8").replace(/\r\n/g, "\n");
  const block = (start: number) => css.slice(start, css.indexOf("}", start));

  it("each tab renders inside one focusable, labelled scroll region, which resets when the tab changes", () => {
    render(<LeadTabs lead={makeLead()} onBack={jest.fn()} onUpdate={jest.fn()} />);
    const region = screen.getByTestId("lead-tab-scroll");
    expect(region).toHaveAttribute("role", "region");
    expect(region).toHaveAttribute("aria-label", "Activity Dashboard");
    expect(region).toHaveAttribute("tabindex", "0");
    expect(region.className).toContain("lead-tab-scroll");
    fireEvent.click(screen.getByRole("tab", { name: "Follow-up" }));
    const followupRegion = screen.getByTestId("lead-tab-scroll");
    expect(followupRegion).toHaveAttribute("aria-label", "Follow-up");
    expect(followupRegion).not.toBe(region); // a new element: the scroll position starts at the top
    fireEvent.click(screen.getByRole("tab", { name: "Requirement" }));
    expect(screen.getByTestId("lead-tab-scroll")).toHaveAttribute("aria-label", "Requirement");
  });

  it("scrolls vertically inside a viewport-based height, never horizontally, and contains the overscroll", () => {
    const rule = block(css.indexOf("\n.lead-tab-scroll {"));
    expect(rule).toMatch(/max-height:\s*max\(320px,\s*calc\(100dvh - /);
    expect(rule).toMatch(/overflow-y:\s*auto/);
    expect(rule).toMatch(/overflow-x:\s*hidden/);
    expect(rule).toMatch(/overscroll-behavior:\s*contain/);
    expect(rule).toMatch(/min-width:\s*0/);
    expect(css).toMatch(/\.lead-tab-scroll img,\n\.lead-tab-scroll pre,\n\.lead-tab-scroll table \{\n\s*max-width: 100%;/);
  });

  it("stays usable on phones: a shorter region that hands the swipe back to the page", () => {
    const phones = css.indexOf("@media (max-width: 639px) {\n  /* Phones");
    expect(phones).toBeGreaterThan(-1);
    const rule = block(css.indexOf(".lead-tab-scroll {", phones));
    expect(rule).toMatch(/max-height:\s*75dvh/);
    expect(rule).toMatch(/overscroll-behavior-y:\s*auto/);
  });
});

describe("KPI summary filters (what the cards ask the server for)", () => {
  it("maps every table filter and leaves the selected card out", () => {
    expect(leadSummaryFilters({ owner: "u2", stage: "Cold", source: "Web", alert: "l7", activityDates: "2026-11-02", kpi: "qualified" }, true))
      .toEqual({ ownerId: "u2", leadStage: "Cold", leadSources: ["Web"], leadId: "l7", activityDates: "2026-11-02", overdueOnly: true });
  });
  it("a funnel group wins over a single stage, and no filter asks for the scoped totals", () => {
    expect(leadSummaryFilters({ stage: "Cold", stages: ["Created", "Cold"] }, false)).toEqual({ leadStages: ["Created", "Cold"] });
    expect(leadSummaryFilters({}, false)).toEqual({});
  });
});
