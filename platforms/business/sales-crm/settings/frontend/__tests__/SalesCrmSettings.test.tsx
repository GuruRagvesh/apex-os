import { act, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "fs";
import { join } from "path";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import SalesCrmSettings from "../components/SalesCrmSettings";
import { chooseOption } from "@apex/shared-ui/testing/select-helpers";

const settingsApi = {
  configuration: jest.fn(), saveConfiguration: jest.fn(), configurationVersions: jest.fn(), configurationVersion: jest.fn(), restoreConfiguration: jest.fn(),
  companyProfile: jest.fn(), saveCompanyProfile: jest.fn(), companyProfileVersions: jest.fn(),
  templateCatalog: jest.fn(), templates: jest.fn(), template: jest.fn(), createTemplate: jest.fn(), updateTemplate: jest.fn(), setTemplateStatus: jest.fn(), templateVersions: jest.fn(), previewTemplate: jest.fn(),
};
const auditApi = { list: jest.fn(), filterOptions: jest.fn(), detail: jest.fn() };
const communicationsApi = { status: jest.fn() };
let mockEntitlement: any = null;
let mockUserId = "u1";

// The Database tab hosts the master database screen; its own tests cover it.
jest.mock("@apex/sales-crm-database", () => ({ SalesCrmDatabase: ({ embedded }: { embedded?: boolean }) => <div data-testid="settings-database">{embedded ? "embedded database" : "database page"}</div> }));
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmSettingsApi: new Proxy({}, { get: (_t, name: string) => (...args: unknown[]) => (settingsApi as any)[name](...args) }),
  salesCrmAuditApi: new Proxy({}, { get: (_t, name: string) => (...args: unknown[]) => (auditApi as any)[name](...args) }),
  salesCrmCommunicationsApi: new Proxy({}, { get: (_t, name: string) => (...args: unknown[]) => (communicationsApi as any)[name](...args) }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: mockEntitlement }),
  SALES_CRM_AUDIT_HIDDEN: "[HIDDEN]",
  SALES_CRM_AUDIT_REDACTED: "[REDACTED]",
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: mockUserId, name: `User ${mockUserId}`, role: "EMPLOYEE" } }),
}));

const MANAGE = ["crm.workspace.open", "crm.settings.manage"];
const AUDIT = ["crm.workspace.open", "crm.audit.view"];
const entitlement = (actions: string[]) => ({ hasWorkspaceAccess: true, actions });
const editable = () => ({
  sla_profile_sharing: 24, sla_req_response: 48, sla_follow_up: 24, sla_payment_follow_up: 72, sla_sourcing: 48,
  sla_rules: [], duplicate_rules: [{ id: "dr-1", collection: "leads", fields: ["email"], action: "reject" }], follow_up_rules: [], notification_rules: [], import_mappings: [],
  form_templates: [], proposal_templates: [], invoice_settings: { prefix: "INV-", next_number: 1001, tax_rate: 18, currency: "INR", payment_terms: "Net 30" },
});
const config = (version = 3) => ({
  key: "default", version, updatedAt: "2026-11-17T08:00:00.000Z", updatedBy: { id: "a1", name: "Asha Admin" }, editable: editable(), defaultedKeys: [],
  readOnly: { lead_statuses: ["Created", "Cold"], pipeline_stages: ["New"], requirement_statuses: ["Deal"], deal_statuses: ["Won"], payment_statuses: ["Paid"], service_lines: ["Cloud Services"] },
});
const catalog = () => ({
  channels: [
    { key: "email", label: "Email", hasSubject: true, bodyMax: 5000, categories: [{ key: "intro", label: "Introduction" }] },
    { key: "whatsapp", label: "WhatsApp", hasSubject: false, bodyMax: 4096, categories: [{ key: "quick_follow_up", label: "Quick Follow-up" }] },
    { key: "teams", label: "Teams", hasSubject: true, bodyMax: 5000, categories: [{ key: "internal_note", label: "Internal Note" }] },
  ],
  placeholders: [{ key: "contact_person", label: "Contact Person", description: "Point of contact name", sensitivity: "normal" }],
  limits: { nameMax: 120, subjectMax: 250, placeholdersMax: 50, templatesMax: 200 },
});
const template = (over: any = {}) => ({ id: "tpl_1", name: "Intro", channel: "email", category: "intro", status: "inactive", revision: 1, updatedAt: "2026-11-17T08:00:00.000Z", updatedBy: { id: "a1", name: "Asha Admin" }, subject: "Hi", body: "Dear {{contact_person}}", placeholders: ["contact_person"], createdAt: "2026-11-17T08:00:00.000Z", createdBy: null, ...over });
const auditRow = (n: number) => ({ recordId: `apex.r${n}`, source: "apex", occurredAt: "2026-11-17T08:00:00.000Z", action: "crm.lead.created", actionLabel: `Lead created ${n}`, entityType: "lead", entityId: `l${n}`, status: null, actor: { kind: "apex", id: "u9", name: "Maya Manager" } });

const renderSettings = (ui: ReactElement = <SalesCrmSettings />) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  const view = render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return { ...view, again: () => view.rerender(<QueryClientProvider client={client}><SalesCrmSettings /></QueryClientProvider>) };
};
const nav = () => screen.getByRole("navigation", { name: "Settings sections" });

beforeEach(() => {
  jest.clearAllMocks();
  mockEntitlement = entitlement([...MANAGE, "crm.audit.view"]);
  mockUserId = "u1";
  settingsApi.configuration.mockResolvedValue(config());
  settingsApi.configurationVersions.mockResolvedValue({ items: [{ version: 3, changedAt: "2026-11-17T08:00:00.000Z", changedBy: { id: "a1", name: "Asha Admin" }, reason: "Tighten", changeType: "update", restoredFromVersion: null }, { version: 2, changedAt: "2026-11-16T08:00:00.000Z", changedBy: null, reason: "Older", changeType: "update", restoredFromVersion: null }], nextCursor: null });
  settingsApi.companyProfile.mockResolvedValue({ exists: false });
  settingsApi.templateCatalog.mockResolvedValue(catalog());
  settingsApi.templates.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 25 });
  auditApi.filterOptions.mockResolvedValue({ actors: [{ kind: "apex", id: "u9", name: "Maya Manager" }], actions: [{ action: "crm.lead.created", label: "Lead created", source: "apex", entityType: "lead" }], entityTypes: [{ key: "lead", label: "Lead" }], sources: [{ key: "all", label: "All" }, { key: "apex", label: "Apex" }, { key: "legacy", label: "Former CRM" }] });
  auditApi.list.mockResolvedValue({ items: [auditRow(1)], nextCursor: null, total: 1, totalCapped: false });
  communicationsApi.status.mockResolvedValue({ mode: "LOG_ONLY", reason: "default", statusLabel: "Logged only — not sent", liveDeliveryAvailable: false, channels: [] });
});

describe("Sales CRM settings workspace (WP-18)", () => {
  it("marks exactly one settings section as current and keeps the active contrast scoped", async () => {
    renderSettings();
    const profile = within(nav()).getByRole("button", { name: "Profile" });
    expect(profile).toHaveAttribute("aria-current", "page");
    const activity = within(nav()).getByRole("button", { name: "Activity Logs" });
    expect(activity).not.toHaveAttribute("aria-current");
    await userEvent.click(activity);
    expect(activity).toHaveAttribute("aria-current", "page");
    expect(profile).not.toHaveAttribute("aria-current");

    const css = readFileSync(join(__dirname, "..", "styles", "settings.module.css"), "utf8");
    expect(css).toMatch(/\.wp18-tab\[aria-current="page"\]\s*\{[^}]*background:\s*var\(--nb-brand\)[^}]*color:\s*var\(--nb-on-brand\)/);
    expect(css).toMatch(/\.wp18-tab\[aria-current="page"\]:hover\s*\{[^}]*background:\s*var\(--nb-brand-hover\)/);
    expect(css).not.toMatch(/\.wp18-tab\[aria-current="page"\][^{]*\{[^}]*!important/);
  });

  it("is refused without either settings action and reads nothing", async () => {
    mockEntitlement = entitlement(["crm.workspace.open", "leads.view"]);
    renderSettings();
    expect(screen.getByText("Settings is not part of your Sales CRM access")).toBeInTheDocument();
    expect(settingsApi.configuration).not.toHaveBeenCalled();
    expect(auditApi.list).not.toHaveBeenCalled();
  });

  it("shows tabs by action only: audit-only people see the activity log, not configuration", async () => {
    mockEntitlement = entitlement(AUDIT);
    renderSettings();
    expect(within(nav()).getAllByRole("button").map((b) => b.textContent)).toEqual(["Profile", "Activity Logs"]); // no database.view
    await userEvent.click(within(nav()).getByRole("button", { name: "Activity Logs" }));
    expect(await screen.findByText("Lead created 1")).toBeInTheDocument();
    expect(settingsApi.configuration).not.toHaveBeenCalled();
  });

  it('approved Managers and the Team Lead (no Admin-only action) see Profile, Activity Logs and Database only, and nothing loads from the configuration endpoints', async () => {
    const MANAGER_ACTIONS = ['crm.workspace.open', 'leads.view', 'leads.create', 'leads.update', 'leads.reassign', 'leads.bulk', 'leads.activity.create', 'followups.manage', 'requirements.manage', 'deals.work', 'deals.amount.view', 'requirements.budget.view', 'sourcing.trainer_budget.view', 'clients.view', 'trainers.view', 'database.view', 'analytics.view', 'crm.audit.view'];
    mockEntitlement = entitlement(MANAGER_ACTIONS);
    renderSettings();
    expect(within(nav()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Profile', 'Activity Logs', 'Database']); // database.view
    for (const hidden of ['Integrations', 'Import Data', 'Advanced Configuration', 'Communication Templates', 'User Management', 'Role Permissions']) {
      expect(within(nav()).queryByRole('button', { name: hidden })).not.toBeInTheDocument();
    }
    expect(settingsApi.configuration).not.toHaveBeenCalled();
    expect(settingsApi.companyProfile).not.toHaveBeenCalled();
    expect(settingsApi.templates).not.toHaveBeenCalled();
  });

  it("settings-only people see configuration, profile and templates but no activity log", async () => {
    mockEntitlement = entitlement(MANAGE);
    renderSettings();
    expect(within(nav()).getAllByRole("button").map((b) => b.textContent)).toEqual(["Profile", "Integrations", "Advanced Configuration", "Communication Templates"]);
    await userEvent.click(within(nav()).getByRole("button", { name: "Advanced Configuration" }));
    expect(await screen.findByText(/Reference only: not yet enforced/)).toBeInTheDocument();
  });

  it("saves only the changed keys with the version read and a reason", async () => {
    const user = userEvent.setup();
    settingsApi.saveConfiguration.mockResolvedValue({ ...config(4), editable: { ...editable(), sla_follow_up: 12 } });
    renderSettings();
    await user.click(within(nav()).getByRole("button", { name: "Advanced Configuration" }));
    const field = await screen.findByLabelText("Follow-up (hours)");
    await user.clear(field);
    await user.type(field, "12");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    const dialog = screen.getByRole("dialog", { name: "Save CRM configuration" });
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("at least 3 characters");
    expect(settingsApi.saveConfiguration).not.toHaveBeenCalled();
    await user.type(within(dialog).getByLabelText("Reason"), "Tighter follow-ups");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(settingsApi.saveConfiguration).toHaveBeenCalledWith({ expectedVersion: 3, reason: "Tighter follow-ups", config: { sla_follow_up: 12 } }));
    expect(await screen.findByText("Saved as version 4.")).toBeInTheDocument();
  });

  it("a stale save opens the stale dialog and reload reads the latest version", async () => {
    const user = userEvent.setup();
    settingsApi.saveConfiguration.mockRejectedValue({ status: 409, code: "SALES_CRM_SETTINGS_STALE", message: "changed", currentVersion: 5 });
    renderSettings();
    await user.click(within(nav()).getByRole("button", { name: "Advanced Configuration" }));
    const field = await screen.findByLabelText("Sourcing (hours)");
    await user.clear(field);
    await user.type(field, "30");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await user.type(screen.getByLabelText("Reason"), "Change sourcing");
    await user.click(screen.getByRole("button", { name: "Save" }));
    const stale = await screen.findByRole("dialog", { name: "The CRM configuration changed" });
    settingsApi.configuration.mockResolvedValue(config(5));
    await user.click(within(stale).getByRole("button", { name: "Reload latest" }));
    expect(await screen.findByText(/Version 5 ·/)).toBeInTheDocument();
    expect((screen.getByLabelText("Sourcing (hours)") as HTMLInputElement).value).toBe("48");
  });

  it("shows the vocabularies read-only and the server's field errors", async () => {
    const user = userEvent.setup();
    settingsApi.saveConfiguration.mockRejectedValue({ status: 400, code: "SALES_CRM_SETTINGS_INVALID", message: "The configuration is not valid.", errors: [{ path: "config.invoice_settings.currency", message: "must be a three-letter ISO 4217 code" }] });
    renderSettings();
    await user.click(within(nav()).getByRole("button", { name: "Advanced Configuration" }));
    expect(await screen.findByText("Managed by Apex (read only)")).toBeInTheDocument();
    expect(screen.getByText("Cloud Services")).toBeInTheDocument();
    const currency = screen.getByLabelText("Currency");
    await user.clear(currency);
    await user.type(currency, "RUPEE");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await user.type(screen.getByLabelText("Reason"), "Currency");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/invoice_settings.currency: must be a three-letter ISO 4217 code/)).toBeInTheDocument();
  });

  it("restores an older version from the history with an idempotency key", async () => {
    const user = userEvent.setup();
    settingsApi.restoreConfiguration.mockResolvedValue({ ...config(4), droppedKeys: ["lead_statuses"] });
    renderSettings();
    await user.click(within(nav()).getByRole("button", { name: "Advanced Configuration" }));
    await user.click(await screen.findByRole("button", { name: "Version history" }));
    const history = await screen.findByRole("dialog", { name: "Configuration history" });
    expect(within(history).getByText("Current version")).toBeInTheDocument();
    await user.click(await within(history).findByRole("button", { name: "Restore version 2" }));
    const confirm = screen.getByRole("dialog", { name: "Restore version 2" });
    await user.type(within(confirm).getByLabelText("Reason"), "Back to v2");
    await user.click(within(confirm).getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(settingsApi.restoreConfiguration).toHaveBeenCalledWith(2, { expectedVersion: 3, reason: "Back to v2" }, expect.stringMatching(/^restore-/)));
    expect(await screen.findByText(/Version 2 restored as version 4\. .*lead_statuses/)).toBeInTheDocument();
  });

  it("creates the first company profile with expectedUpdatedAt null and an upper-case currency", async () => {
    const user = userEvent.setup();
    settingsApi.saveCompanyProfile.mockResolvedValue({ exists: true, companyName: "Acme", companyAddress: "Pune", timezone: "Asia/Kolkata", currency: "USD", contactDetails: "hi@acme.test", updatedAt: "2026-11-17T09:00:00.000Z", updatedBy: null });
    renderSettings();
    await user.click(screen.getByRole("button", { name: "Open Company Profile" }));
    await user.type(await screen.findByLabelText("Company name"), "Acme");
    await user.type(screen.getByLabelText("Address"), "Pune");
    const currency = screen.getByLabelText("Currency");
    await user.clear(currency);
    await user.type(currency, "usd");
    await user.type(screen.getByLabelText("Contact details"), "hi@acme.test");
    await user.click(screen.getByRole("button", { name: "Save profile" }));
    await user.type(screen.getByLabelText("Reason"), "Set up company");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(settingsApi.saveCompanyProfile).toHaveBeenCalledWith({ companyName: "Acme", companyAddress: "Pune", timezone: "Asia/Kolkata", currency: "USD", contactDetails: "hi@acme.test", expectedUpdatedAt: null, reason: "Set up company" }));
    expect(await screen.findByText("Company profile saved.")).toBeInTheDocument();
  });

  it("creates a template as inactive with an idempotency key and previews it as plain text", async () => {
    const user = userEvent.setup();
    settingsApi.previewTemplate.mockResolvedValue({ subject: "Hi", body: "<b>Dear Priya</b>", placeholdersUsed: ["contact_person"] });
    settingsApi.createTemplate.mockResolvedValue(template());
    renderSettings();
    await user.click(within(nav()).getByRole("button", { name: "Communication Templates" }));
    expect(await screen.findByText("No templates yet. Create the first one.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "New template" }));
    const dialog = screen.getByRole("dialog", { name: "New template" });
    await user.type(within(dialog).getByLabelText("Name"), "Intro");
    await user.type(within(dialog).getByLabelText(/^Message/), "Dear ");
    await user.click(within(dialog).getByRole("button", { name: "Contact Person" }));
    expect((within(dialog).getByLabelText(/^Message/) as HTMLTextAreaElement).value).toBe("Dear {{contact_person}}");
    await user.click(within(dialog).getByRole("button", { name: "Preview" }));
    const preview = await within(dialog).findByRole("region", { name: "Preview with sample data" });
    expect(preview).toHaveTextContent("<b>Dear Priya</b>");
    expect(preview.querySelector("b")).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Save template" }));
    await waitFor(() => expect(settingsApi.createTemplate).toHaveBeenCalledWith(expect.objectContaining({ name: "Intro", channel: "email", category: "intro", body: "Dear {{contact_person}}" }), expect.stringMatching(/^tpl-create-/)));
    expect(await screen.findByText("“Intro” was created as inactive.")).toBeInTheDocument();
  });

  it("explains unknown placeholders and hides the subject for WhatsApp", async () => {
    const user = userEvent.setup();
    settingsApi.createTemplate.mockRejectedValue({ status: 400, code: "SALES_CRM_TEMPLATE_PLACEHOLDER_UNKNOWN", message: "x", keys: ["nope"] });
    renderSettings();
    await user.click(within(nav()).getByRole("button", { name: "Communication Templates" }));
    await user.click(await screen.findByRole("button", { name: "New template" }));
    const dialog = screen.getByRole("dialog", { name: "New template" });
    chooseOption(within(dialog).getByLabelText("Channel"), "WhatsApp"); // whatsapp
    expect(within(dialog).queryByLabelText("Subject")).toBeNull();
    await user.type(within(dialog).getByLabelText("Name"), "Ping");
    await user.type(within(dialog).getByLabelText(/^Message/), "Hi");
    await user.click(within(dialog).getByRole("button", { name: "Save template" }));
    expect(await within(dialog).findByText("These placeholders do not exist: {{nope}}.")).toBeInTheDocument();
    expect(settingsApi.createTemplate).toHaveBeenCalledWith(expect.objectContaining({ channel: "whatsapp", category: "quick_follow_up", subject: "" }), expect.any(String));
  });

  it("activates a template with its revision; there is no delete button", async () => {
    const user = userEvent.setup();
    settingsApi.templates.mockResolvedValue({ items: [template()], total: 1, page: 1, pageSize: 25 });
    settingsApi.setTemplateStatus.mockResolvedValue(template({ status: "active", revision: 2 }));
    renderSettings();
    await user.click(within(nav()).getByRole("button", { name: "Communication Templates" }));
    await user.click(await screen.findByRole("button", { name: "Activate Intro" }));
    await waitFor(() => expect(settingsApi.setTemplateStatus).toHaveBeenCalledWith("tpl_1", { status: "active", expectedRevision: 1 }));
    expect(await screen.findByText("“Intro” is now active.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /delete/i })).toBeNull();
  });

  it("activity log: server filters, keyset Load more, capped total and hidden values explained", async () => {
    const user = userEvent.setup();
    mockEntitlement = entitlement(AUDIT);
    auditApi.list.mockResolvedValueOnce({ items: [auditRow(1)], nextCursor: "c1", total: 10000, totalCapped: true }).mockResolvedValueOnce({ items: [auditRow(2)], nextCursor: null, total: 10000, totalCapped: true });
    auditApi.detail.mockResolvedValue({ ...auditRow(1), before: null, after: { email: "[HIDDEN]", note: "ok" }, metadata: { apiKey: "[REDACTED]" }, ipAddress: null, userAgent: null });
    renderSettings();
    await user.click(within(nav()).getByRole("button", { name: "Activity Logs" }));
    expect(await screen.findByText("More than 10,000 entries")).toBeInTheDocument();
    expect(auditApi.list).toHaveBeenCalledWith(expect.objectContaining({ source: "all", limit: 50, from: expect.stringMatching(/T00:00:00.000Z$/), to: expect.stringMatching(/T23:59:59.999Z$/) }), expect.anything());
    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Lead created 2")).toBeInTheDocument();
    expect(auditApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: "c1" }), expect.anything());
    await user.click(screen.getByRole("button", { name: /View details of Lead created 1/ }));
    const dialog = await screen.findByRole("dialog", { name: "Lead created 1" });
    expect(await within(dialog).findByText(/marks values your Sales CRM access does not show/)).toBeInTheDocument();
    const changes = within(dialog).getByRole("table");
    expect(within(changes).getByRole("rowheader", { name: "Email" })).toBeInTheDocument();
    expect(within(changes).getByText("[HIDDEN]")).toBeInTheDocument(); // the value is withheld by the server and stays a marker
    expect(within(changes).getByText("ok")).toBeInTheDocument();
    expect(within(dialog).getByText("[REDACTED]")).toBeInTheDocument();
  });

  it("refuses a date range over 366 days before asking the server", async () => {
    const user = userEvent.setup();
    mockEntitlement = entitlement(AUDIT);
    renderSettings();
    await user.click(within(nav()).getByRole("button", { name: "Activity Logs" }));
    const from = await screen.findByLabelText("From");
    await user.clear(from);
    await user.type(from, "2024-01-01");
    expect(screen.getByRole("alert")).toHaveTextContent("at most 366 days");
    expect(screen.getByRole("button", { name: "Apply filters" })).toBeDisabled();
  });

  it("mid-session removal of crm.settings.manage closes the open dialog and hides the settings tabs", async () => {
    const user = userEvent.setup();
    const view = renderSettings();
    await user.click(within(nav()).getByRole("button", { name: "Advanced Configuration" }));
    await user.click(await screen.findByRole("button", { name: "Version history" }));
    expect(await screen.findByRole("dialog", { name: "Configuration history" })).toBeInTheDocument();
    mockEntitlement = entitlement(AUDIT);
    await act(async () => view.again());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(nav()).getAllByRole("button").map((b) => b.textContent)).toEqual(["Profile", "Activity Logs"]);
  });

  it("loads integration status only after a settings manager selects its tab", async () => {
    const user = userEvent.setup();
    renderSettings();
    expect(communicationsApi.status).not.toHaveBeenCalled();
    await user.click(within(nav()).getByRole("button", { name: "Integrations" }));
    expect(await screen.findByText("Communication integrations")).toBeInTheDocument();
    for (const heading of ["Outlook Email Integration", "WhatsApp Business", "Teams Internal Messaging"]) {
      expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
    }
    expect(screen.queryByText("Logged only — not sent")).not.toBeInTheDocument();
    expect(screen.getAllByText("Not available in this build")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /connect/i })).toBeNull();
    expect(screen.queryByText(/MICROSOFT_|WEBHOOK|ACCESS_TOKEN|PHONE_NUMBER_ID/i)).toBeNull();
    expect(communicationsApi.status).toHaveBeenCalledTimes(1);
  });

  it("an account switch drops the previous person's data", async () => {
    const user = userEvent.setup();
    const view = renderSettings();
    await user.click(within(nav()).getByRole("button", { name: "Advanced Configuration" }));
    expect(await screen.findByText(/Version 3 ·/)).toBeInTheDocument();
    mockUserId = "u2";
    settingsApi.configuration.mockReturnValue(new Promise(() => undefined));
    await act(async () => view.again());
    expect(screen.queryByText(/Version 3 ·/)).toBeNull();
    await user.click(within(nav()).getByRole("button", { name: "Advanced Configuration" }));
    expect(settingsApi.configuration).toHaveBeenCalledTimes(2);
  });

  it("links profile and password to their Apex owners; the Database tab shows the master database on the page (owner 2026-12-14)", async () => {
    const user = userEvent.setup();
    mockEntitlement = entitlement([...AUDIT, "database.view", "database.import"]);
    renderSettings();
    expect(screen.getByRole("link", { name: "Open My Profile" })).toHaveAttribute("href", "/profile");
    expect(screen.getByRole("link", { name: "Open Password Settings" })).toHaveAttribute("href", "/settings?tab=security");
    expect(within(nav()).queryByRole("button", { name: "User Management" })).toBeNull();
    expect(within(nav()).queryByRole("button", { name: "Import Data" })).toBeNull();
    await user.click(within(nav()).getByRole("button", { name: "Database" }));
    expect(screen.getByTestId("settings-database")).toHaveTextContent("embedded database");
    expect(screen.queryByRole("link", { name: "Open Import Data" })).toBeNull(); // no link out to another page
  });

  it("shows familiar user and permission labels only with evaluated access administration", async () => {
    const user = userEvent.setup();
    mockEntitlement = entitlement([...MANAGE, "crm.access.admin"]);
    renderSettings();
    await user.click(within(nav()).getByRole("button", { name: "User Management" }));
    expect(screen.getByRole("link", { name: "Open User Management" })).toHaveAttribute("href", "/users");
    await user.click(within(nav()).getByRole("button", { name: "Role Permissions" }));
    expect(screen.getByRole("link", { name: "Open Users & Roles" })).toHaveAttribute("href", "/users");
  });

  it("searches the familiar settings labels without creating decorative results", async () => {
    const user = userEvent.setup();
    mockEntitlement = entitlement([...MANAGE, "crm.audit.view"]);
    renderSettings();
    await user.type(screen.getByRole("searchbox", { name: "Search settings" }), "communication");
    expect(within(nav()).getAllByRole("button").map((button) => button.textContent)).toEqual(["Communication Templates"]);
    await user.clear(screen.getByRole("searchbox", { name: "Search settings" }));
    await user.type(screen.getByRole("searchbox", { name: "Search settings" }), "missing section");
    expect(screen.getByText("No settings sections match.")).toBeInTheDocument();
  });
});
