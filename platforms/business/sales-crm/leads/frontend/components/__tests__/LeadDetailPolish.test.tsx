import { readFileSync } from "fs";
import { join } from "path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import LeadInfoPanel, { NOT_RECORDED } from "../LeadInfoPanel";
import LeadTabs from "../LeadTabs";
import FollowupTab from "../FollowupTab";
import { OWNER_ACTIONS, api, followupRow, followupsApi, makeLead, renderWithQuery } from "../../__tests__/test-utils";

const mockApi = api();
const mockFollowups = followupsApi();
let mockActions: string[] = OWNER_ACTIONS;
let mockTab: string | null = null;
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmLeadsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  salesCrmFollowupsApi: new Proxy({}, { get: (_t, key: string) => (mockFollowups as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "Omar Owner", role: "EMPLOYEE" } }),
}));
jest.mock("next/navigation", () => ({ useSearchParams: () => ({ get: (name: string) => (name === "tab" ? mockTab : null) }) }));
jest.mock("../ActivityTab", () => ({ __esModule: true, default: () => <div data-testid="activity-tab" /> }));
jest.mock("../RequirementTab", () => ({ __esModule: true, default: () => <div data-testid="requirement-tab" /> }));
jest.mock("../CommunicationHistory", () => ({ __esModule: true, default: () => <div data-testid="comm-history" /> }));

const read = (...parts: string[]) => readFileSync(join(__dirname, "..", "..", ...parts), "utf8").replace(/\r\n/g, "\n");
const css = read("styles", "leads.module.css");
const stripComments = (value: string) => value.replace(/\/\*[\s\S]*?\*\//g, "");
/** The declarations of the last rule whose selector list is exactly `selector`. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.\[\]()*>:]/g, "\\$&");
  const all = [...css.matchAll(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, "g"))];
  return all.length ? stripComments(all[all.length - 1][1]) : "";
}
const rowOf = (label: string) => screen.getByText(label, { selector: "span" }).parentElement as HTMLElement;
const valueOf = (label: string) => rowOf(label).lastElementChild as HTMLElement;

beforeEach(() => { jest.clearAllMocks(); mockActions = OWNER_ACTIONS; mockTab = null; mockFollowups.list.mockResolvedValue([]); });

describe("Lead profile card: label/value rows", () => {
  it("renders every profile field as one row of a label and a value, in the same order", () => {
    renderWithQuery(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} />);
    const labels = ["POC", "Role", "Phone", "Email", "Location"];
    const metrics = ["Lead Score", "Next follow-up"];
    for (const label of [...labels, ...metrics]) {
      const row = rowOf(label);
      expect(row.className).toContain("lead-field-row");
      expect(row.children).toHaveLength(2);
      expect(row.firstElementChild).toHaveTextContent(label);
    }
    const rows = labels.map((label) => rowOf(label));
    expect(new Set(rows.map((row) => row.parentElement)).size).toBe(1);
    // Reference layout: score and next follow-up are separate tiles in their own block.
    const tiles = metrics.map((label) => rowOf(label));
    expect(tiles[0].parentElement).toBe(tiles[1].parentElement);
    expect(tiles[0].parentElement).not.toBe(rows[0].parentElement);
    expect(screen.getByLabelText("Lead stage")).toBeInTheDocument();
    expect(rowOf("Owner").parentElement).not.toBe(rows[0].parentElement);
    expect(rowOf("Lead Age").parentElement).toBe(rowOf("Owner").parentElement);
  });

  it("uses one predictable label column and a shrinkable value column, aligned on the first baseline", () => {
    const row = rule(".lead-field-row");
    expect(row).toMatch(/grid-template-columns: var\(--lead-field-label-width, 128px\) minmax\(0, 1fr\)/);
    expect(row).toMatch(/align-items: baseline/);
    expect(rule(".lead-field-label")).toMatch(/line-height: 1\.4/);
    expect(rule(".lead-field-value")).toMatch(/line-height: 1\.4/);
  });

  it("separates rows with a hairline from a theme token, and no fixed colour", () => {
    expect(rule(".lead-field-row")).toMatch(/border-bottom: 1px solid var\(--color-border-light\)/);
    expect(rule(".lead-field-row:last-child")).toMatch(/border-bottom: 0/);
    for (const selector of [".lead-field-row", ".lead-field-label", ".lead-field-value.lead-field-empty"]) {
      expect(rule(selector)).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|\bwhite\b|\bblack\b/i);
    }
  });

  it("wraps long email, phone and location values (LinkedIn uses the same value class) inside their column", () => {
    const long = "averyveryverylongaddress.with.no.spaces.at.all.example.company.international@subdomain.organisation-with-a-long-name.example.test";
    renderWithQuery(<LeadInfoPanel lead={makeLead({ email: long, location: `${long} / ${long}`})} onUpdate={jest.fn()} />);
    expect(valueOf("Email")).toHaveTextContent(long);
    expect(valueOf("Location")).toHaveTextContent(long);
    expect(rule(".lead-field-value")).toMatch(/overflow-wrap: anywhere/);
    expect(rule(".lead-field-value")).toMatch(/min-width: 0/);
    expect(rule(".lead-field-grid")).toMatch(/min-width: 0/);
    expect(rule(".lead-info-panel")).toMatch(/min-width: 0/);
    expect(css).not.toMatch(/\.lead-field-(?:row|value|grid)[^{]*\{[^}]*white-space: nowrap/);
  });

  it("collapses to one column on small screens without losing the wrapping", () => {
    const small = css.match(/@media \(max-width: 480px\) \{\s*\.lead-field-row \{([^}]*)\}/)![1];
    expect(small).toMatch(/grid-template-columns: minmax\(0, 1fr\)/);
  });
});

describe("Lead profile card: missing values are neutral", () => {
  it("shows Not recorded for a missing Role and Location, as a muted value", () => {
    renderWithQuery(<LeadInfoPanel lead={makeLead({ designation: "", location: "" })} onUpdate={jest.fn()} />);
    for (const label of ["Role", "Location"]) {
      const value = valueOf(label);
      expect(value).toHaveTextContent(NOT_RECORDED);
      expect(value.className).toContain("lead-field-empty");
    }
    expect(NOT_RECORDED).toBe("Not recorded");
    expect(rule(".lead-field-value.lead-field-empty")).toMatch(/color: var\(--color-text-muted\)/);
  });

  it("does not use a dash for a missing phone, email or score", () => {
    renderWithQuery(<LeadInfoPanel lead={makeLead({ phone: "", email: "", leadScore: undefined })} onUpdate={jest.fn()} />);
    for (const label of ["Phone", "Email", "Lead Score"]) expect(valueOf(label)).toHaveTextContent(NOT_RECORDED);
  });

  it("applies no warning or validation styling to an ordinary missing value, read-only or while editing", () => {
    const { container } = renderWithQuery(<LeadInfoPanel lead={makeLead({ designation: "", location: "", linkedin: "", website: "" })} onUpdate={jest.fn()} />);
    expect(container.innerHTML).not.toMatch(/lead-field-reminder|lead-input-reminder|lead-field-error-input/);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.doubleClick(screen.getByRole("heading", { name: "Acme Corp" }));
    expect(container.innerHTML).not.toMatch(/lead-field-reminder|lead-input-reminder|lead-field-error-input/);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("no longer defines or uses the yellow dashed reminder box for read-only values", () => {
    expect(read("components", "LeadInfoPanel.tsx")).not.toMatch(/reminderClass|lead-field-reminder/);
  });

  it("shows a protected value as the ****** mask, not as Not recorded or Hidden, when the server withheld it", () => {
    renderWithQuery(<LeadInfoPanel lead={makeLead({ email: "", phone: "", designation: "", access: { canViewContact: false, canEdit: false, isFormerOwner: false, isReadOnly: true } })} onUpdate={jest.fn()} />);
    for (const label of ["Role", "Phone", "Email"]) expect(valueOf(label)).toHaveTextContent("******");
    expect(screen.queryByText("Hidden")).not.toBeInTheDocument();
  });

  it("keeps real values as they are", () => {
    renderWithQuery(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} />);
    expect(valueOf("Role")).toHaveTextContent("CTO");
    expect(valueOf("Location")).toHaveTextContent("Pune");
    expect(valueOf("Role").className).not.toContain("lead-field-empty");
  });
});

describe("Lead tabs: Follow-up", () => {
  it("labels the tab Follow-up, never Followup, and keeps its stored key", () => {
    renderWithQuery(<LeadTabs lead={makeLead()} onUpdate={jest.fn()} onBack={jest.fn()} />);
    const tabs = within(screen.getByRole("tablist")).getAllByRole("tab").map((tab) => tab.textContent);
    expect(tabs).toEqual(["Activity Dashboard", "Follow-up", "Requirement"]);
    expect(screen.queryByRole("tab", { name: "Followup" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Follow-up" }));
    expect(screen.getByRole("tab", { name: "Follow-up" })).toHaveAttribute("aria-selected", "true");
  });

  it("still opens from the unchanged ?tab=followup route value", () => {
    mockTab = "followup";
    renderWithQuery(<LeadTabs lead={makeLead()} onUpdate={jest.fn()} onBack={jest.fn()} />);
    expect(screen.getByRole("tab", { name: "Follow-up" })).toHaveAttribute("aria-selected", "true");
  });

  it("labels the next follow-up row Next follow-up", () => {
    renderWithQuery(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} />);
    expect(screen.getByText("Next follow-up", { selector: "span" })).toBeInTheDocument();
    expect(screen.queryByText("Next FollowUp")).not.toBeInTheDocument();
  });

  it("changes no backend name: the API field, route key and tab id keep their Followup spelling", () => {
    const tabs = read("components", "LeadTabs.tsx");
    expect(tabs).toMatch(/queryTab === "followup"/);
    expect(tabs).toMatch(/setActiveTab\("Followup"\)/);
    expect(read("components", "LeadInfoPanel.tsx")).toMatch(/nextFollowUpDate/);
  });
});

describe("Timeline", () => {
  it("insets the date heading by the same amount as the marker column, so it lines up with the cards", () => {
    expect(rule(".lead-timeline")).toMatch(/--lead-timeline-marker: 24px/);
    expect(rule(".lead-timeline")).toMatch(/--lead-timeline-inset: calc\(var\(--lead-timeline-marker\) \+ var\(--space-4\)\)/);
    expect(rule(".lead-timeline-date")).toMatch(/padding: var\(--space-2\) 0 var\(--space-2\) var\(--lead-timeline-inset\)/);
    expect(rule(".lead-followup-tab .lead-timeline-date")).toMatch(/padding: var\(--space-1\) 0 var\(--space-1\) var\(--lead-timeline-inset\)/);
    expect(rule(".lead-timeline-marker")).toMatch(/width: var\(--lead-timeline-marker\)/);
    expect(rule(".lead-timeline-item")).toMatch(/gap: var\(--space-4\)/);
  });

  it("keeps the vertical line on the marker's centre line", () => {
    expect(rule(".lead-timeline-items::before")).toMatch(/left: calc\(var\(--lead-timeline-marker\) \/ 2 - 1px\)/);
    expect(rule(".lead-timeline-items::before")).toMatch(/width: 2px/);
  });

  it("gives the activity and follow-up action rows the same right alignment", () => {
    for (const selector of [".lead-activity-row-actions", ".lead-followup-actions"]) {
      const actions = rule(selector);
      expect(actions).toMatch(/justify-content: flex-end/);
      expect(actions).toMatch(/align-items: center/);
      expect(actions).toMatch(/gap: var\(--space-2\)/);
    }
  });

  it("renders the follow-up timeline with a date heading, a marker and a card, and no removed heading", async () => {
    mockFollowups.list.mockResolvedValue([followupRow()]);
    const { container } = renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    expect(await screen.findByText("Ring back")).toBeInTheDocument();
    const group = container.querySelector('[class*="lead-timeline-group"]')!;
    expect(group.children[0].className).toContain("lead-timeline-date");
    expect(group.children[1].className).toContain("lead-timeline-items");
    expect(group.querySelector('[class*="lead-timeline-marker"]')).toBeInTheDocument();
    expect(screen.queryByText("Follow-up tracker")).not.toBeInTheDocument();
    expect(screen.queryByText("Lead activity history")).not.toBeInTheDocument();
  });

  it("keeps the action buttons in the card and the voice-note control present", async () => {
    mockFollowups.list.mockResolvedValue([followupRow()]);
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    await screen.findByText("Ring back");
    const actions = document.querySelector('[class*="lead-followup-actions"]') as HTMLElement;
    expect(within(actions).getByRole("button", { name: /Complete/ })).toBeInTheDocument();
    expect(document.querySelector('[class*="lead-timeline-card"]')).toContainElement(actions);
    expect(screen.getAllByText(/voice note/i).length).toBeGreaterThan(0);
  });

  it("does not bring back the removed headings in either tab", () => {
    for (const file of ["ActivityTab.tsx", "FollowupTab.tsx"]) {
      const source = read("components", file);
      expect(source).not.toMatch(/Lead activity history|Follow-up tracker/);
    }
  });
});
