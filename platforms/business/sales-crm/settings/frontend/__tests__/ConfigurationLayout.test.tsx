import { readFileSync } from "fs";
import { join } from "path";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ConfigurationTab from "../components/configuration/ConfigurationTab";
import { SLA_FIELDS } from "../lib/config-fields";

const settingsApi = { configuration: jest.fn(), saveConfiguration: jest.fn(), configurationVersions: jest.fn(), configurationVersion: jest.fn(), restoreConfiguration: jest.fn() };
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmSettingsApi: new Proxy({}, { get: (_t, name: string) => (...args: unknown[]) => (settingsApi as any)[name](...args) }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { hasWorkspaceAccess: true, actions: ["crm.workspace.open", "crm.settings.manage"] } }),
}));

const css = readFileSync(join(__dirname, "..", "styles", "settings.module.css"), "utf8").replace(/\r\n/g, "\n");
const stripComments = (value: string) => value.replace(/\/\*[\s\S]*?\*\//g, "");
/** The declarations of the last rule whose selector list is exactly `selector`. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.\[\]()*>:]/g, "\\$&");
  const all = [...css.matchAll(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, "g"))];
  return all.length ? stripComments(all[all.length - 1][1]) : "";
}

const editable = () => ({
  sla_profile_sharing: 24, sla_req_response: 48, sla_follow_up: 24, sla_payment_follow_up: 72, sla_sourcing: 48, journey_stuck_days: { follow_up: 3, proposal: 7 },
  sla_rules: [],
  duplicate_rules: [
    { id: "dr-1", collection: "leads", fields: ["email"], action: "reject" },
    { id: "dr-2", collection: "clients", fields: ["company_name", "website"], action: "warn" },
  ],
  follow_up_rules: [], notification_rules: [], import_mappings: [], form_templates: [], proposal_templates: [],
  invoice_settings: { prefix: "INV-", next_number: 1001, tax_rate: 18, currency: "INR", payment_terms: "Net 30" },
});
const config = () => ({
  key: "default", version: 3, updatedAt: "2026-11-17T08:00:00.000Z", updatedBy: { id: "a1", name: "Asha Admin" }, editable: editable(), defaultedKeys: [],
  readOnly: { lead_statuses: ["Created"], pipeline_stages: ["New"], requirement_statuses: ["Deal"], deal_statuses: ["Won"], payment_statuses: ["Paid"], service_lines: ["Cloud Services"] },
});
const renderTab = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><ConfigurationTab userId="u1" /></QueryClientProvider>);
};
const slaGroup = () => screen.getByRole("group", { name: "SLA hours" });
const mutations = () => [settingsApi.saveConfiguration, settingsApi.restoreConfiguration];

beforeEach(() => {
  jest.clearAllMocks();
  settingsApi.configuration.mockResolvedValue(config());
  settingsApi.configurationVersions.mockResolvedValue({ items: [], nextCursor: null });
});

describe("Advanced Configuration: SLA fields align", () => {
  it("renders every SLA field as a label followed by its input inside one grid field", async () => {
    renderTab();
    await screen.findByText(/Reference only/);
    const group = slaGroup();
    const fields = Array.from(group.querySelectorAll('[class*="wp18-field"]')) as HTMLElement[];
    expect(fields).toHaveLength(SLA_FIELDS.length);
    expect(new Set(fields.map((field) => field.parentElement)).size).toBe(1);
    expect(fields[0].parentElement!.className).toContain("wp18-sla-grid");
    for (const [index, field] of fields.entries()) {
      expect(field.children).toHaveLength(2);
      expect(field.children[0].tagName).toBe("LABEL");
      expect(field.children[1].tagName).toBe("INPUT");
      expect(field.children[0]).toHaveTextContent(`${SLA_FIELDS[index].label} (hours)`);
      expect(field.children[0]).toHaveAttribute("for", field.children[1].id);
    }
  });

  it("aligns by grid, not by per-field margins or inline styles", async () => {
    renderTab();
    await screen.findByText(/Reference only/);
    for (const field of Array.from(slaGroup().querySelectorAll('[class*="wp18-field"]'))) {
      expect(field.getAttribute("style")).toBeNull();
      expect(field.children[0].getAttribute("style")).toBeNull();
      expect(field.children[1].getAttribute("style")).toBeNull();
    }
    const field = rule(".wp18-sla-grid > .wp18-field,\n.wp18-rule-grid > .wp18-field");
    expect(field).toMatch(/display: grid/);
    expect(field).toMatch(/grid-row: span 2/);
    expect(field).toMatch(/grid-template-rows: subgrid/);
    expect(field).toMatch(/margin: 0/);
    expect(field).not.toMatch(/margin-(?:top|bottom|left|right)|padding-top/);
  });

  it("keeps every control of a row at the same height when a label wraps: shared label and control tracks", () => {
    const label = rule(".wp18-sla-grid > .wp18-field > label,\n.wp18-rule-grid > .wp18-field > label");
    expect(label).toMatch(/align-self: end/);
    expect(label).toMatch(/overflow-wrap: anywhere/);
    expect(rule(".wp18-sla-grid > .wp18-field,\n.wp18-rule-grid > .wp18-field")).toMatch(/row-gap: 4px/);
  });

  it("falls back to a bottom-aligned column where subgrid is unavailable", () => {
    const fallback = css.match(/@supports not \(grid-template-rows: subgrid\) \{([\s\S]*?)\n\}/)![1];
    expect(fallback).toMatch(/\.wp18-sla-grid > \.wp18-field/);
    expect(fallback).toMatch(/flex-direction: column/);
    expect(fallback).toMatch(/justify-content: flex-end/);
    expect(fallback).toMatch(/grid-row: auto/);
  });

  it("keeps wrapping responsively: auto-fit columns, no fixed widths, and one column on phones", () => {
    const grid = rule(".wp18-sla-grid, .wp18-form-grid, .wp18-filters, .wp18-rule-grid");
    expect(grid).toMatch(/grid-template-columns: repeat\(auto-fit, minmax\(180px, 1fr\)\)/);
    expect(grid).toMatch(/gap: 12px/);
    expect(rule(".wp18-span-2")).toMatch(/grid-column: span 2/);
    expect(css).toMatch(/@media \(max-width: 640px\) \{[\s\S]*?\.wp18-span-2 \{ grid-column: auto; \}/);
    expect(css).not.toMatch(/\.wp18-field[^{]*\{[^}]*(?:min-)?width: \d+px/);
  });

  it("uses the same field alignment for the template and invoice fieldsets", async () => {
    renderTab();
    await screen.findByText(/Reference only/);
    for (const name of ["Templates", "Invoice settings"]) {
      const fieldset = screen.getByRole("group", { name });
      const fields = fieldset.querySelectorAll('[class*="wp18-field"]');
      expect(fields.length).toBeGreaterThan(0);
      fields.forEach((field) => expect(field.parentElement!.className).toContain("wp18-sla-grid"));
    }
  });
});

describe("Advanced Configuration: duplicate rules rows align", () => {
  it("lays each duplicate rule out in the same grid with the same field structure", async () => {
    renderTab();
    await screen.findByText(/Reference only/);
    const cards = [screen.getByRole("group", { name: "Duplicate rules 1" }), screen.getByRole("group", { name: "Duplicate rules 2" })];
    const shape = (card: HTMLElement) => Array.from(card.querySelector('[class*="wp18-rule-grid"]')!.children).map((child) => `${child.tagName}:${child.className.includes("wp18-field") ? "field" : "other"}:${child.querySelector("label")?.textContent ?? ""}`);
    expect(shape(cards[0])).toEqual(shape(cards[1]));
    expect(shape(cards[0]).length).toBeGreaterThanOrEqual(3);
    for (const card of cards) {
      for (const field of Array.from(card.querySelectorAll('[class*="wp18-field"]'))) {
        expect(field.parentElement!.className).toContain("wp18-rule-grid");
        expect(field.children[0].tagName).toBe("LABEL");
        expect(field.getAttribute("style")).toBeNull();
      }
      expect(within(card).getByRole("button", { name: /Remove duplicate rules/ })).toBeInTheDocument();
    }
  });

  it("lines a checkbox row up with the controls beside it", () => {
    expect(rule(".wp18-rule-grid > .wp18-check")).toMatch(/grid-row: span 2/);
    expect(rule(".wp18-rule-grid > .wp18-check")).toMatch(/align-self: end/);
  });

  it("keeps the rule values the server sent", async () => {
    renderTab();
    await screen.findByText(/Reference only/);
    const first = screen.getByRole("group", { name: "Duplicate rules 1" });
    expect(within(first).getByDisplayValue("email")).toBeInTheDocument();
    const second = screen.getByRole("group", { name: "Duplicate rules 2" });
    expect(within(second).getByDisplayValue("company_name, website")).toBeInTheDocument();
  });
});

describe("Advanced Configuration: behaviour is unchanged", () => {
  it("keeps the Reference only banner, the defaults and the version line", async () => {
    renderTab();
    expect(await screen.findByText(/Reference only: not yet enforced\. The settings below are recorded for your team; Sales CRM workflows do not apply them yet\./)).toBeInTheDocument();
    expect(screen.getByLabelText("Follow-up (hours)")).toHaveValue(24);
    expect(screen.getByLabelText("Sourcing (hours)")).toHaveValue(48);
    expect(screen.getByLabelText("Tax rate (%)")).toHaveValue(18);
    expect(screen.getByText(/Version 3 · saved/)).toBeInTheDocument();
  });

  it("leaves Save and Discard disabled until something changes, then enables both, and Discard restores the value", async () => {
    const user = userEvent.setup();
    renderTab();
    await screen.findByText(/Reference only/);
    const save = screen.getByRole("button", { name: "Save changes" });
    const discard = screen.getByRole("button", { name: "Discard changes" });
    expect(save).toBeDisabled();
    expect(discard).toBeDisabled();
    const field = screen.getByLabelText("Follow-up (hours)");
    await user.clear(field);
    await user.type(field, "12");
    expect(save).toBeEnabled();
    expect(discard).toBeEnabled();
    await user.click(discard);
    expect(field).toHaveValue(24);
    expect(save).toBeDisabled();
    expect(discard).toBeDisabled();
  });

  it("asks for a reason before saving, and rendering or editing alone writes nothing", async () => {
    const user = userEvent.setup();
    renderTab();
    await screen.findByText(/Reference only/);
    for (const mutation of mutations()) expect(mutation).not.toHaveBeenCalled();
    const field = screen.getByLabelText("Follow-up (hours)");
    await user.clear(field);
    await user.type(field, "12");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByRole("dialog", { name: "Save CRM configuration" })).toBeInTheDocument();
    for (const mutation of mutations()) expect(mutation).not.toHaveBeenCalled();
  });

  it("saves the client journey limits, which are in use, next to the reference settings", async () => {
    const user = userEvent.setup();
    renderTab();
    await user.clear(await screen.findByLabelText("Stuck in Proposal after (days)"));
    await user.type(screen.getByLabelText("Stuck in Proposal after (days)"), "10");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(within(screen.getByRole("dialog", { name: "Save CRM configuration" })).getByText(/journey_stuck_days/)).toBeInTheDocument();
  });

  it("does not change the configuration defaults or the field list", () => {
    expect(SLA_FIELDS.map((field) => field.key)).toEqual(["sla_profile_sharing", "sla_req_response", "sla_follow_up", "sla_payment_follow_up", "sla_sourcing"]);
  });
});
