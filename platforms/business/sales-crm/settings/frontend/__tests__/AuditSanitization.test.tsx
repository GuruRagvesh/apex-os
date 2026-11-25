import { readFileSync } from "fs";
import { join } from "path";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import AuditTab from "../components/audit/AuditTab";
import { changesOf } from "../components/audit/AuditDetailDialog";

const auditApi = { list: jest.fn(), filterOptions: jest.fn(), detail: jest.fn() };
let mockEntitlement: any = null;
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmAuditApi: new Proxy({}, { get: (_t, name: string) => (...args: unknown[]) => (auditApi as any)[name](...args) }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: mockEntitlement }),
  SALES_CRM_AUDIT_HIDDEN: "[HIDDEN]",
  SALES_CRM_AUDIT_REDACTED: "[REDACTED]",
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "Subrat Admin", role: "SUPER_ADMIN" } }),
}));

const CUID_ENTITY = "cmwqdl9740006hzwvyis195ve";
const CUID_OWNER = "cmp6ux3a8002q13yg2xixkjkl";
const CUID_FK = "cmwt422jj0004yhw6uosl05c4";
const row = (n: number, over: Record<string, unknown> = {}) => ({
  recordId: `apex.${CUID_ENTITY.slice(0, 20)}${n}`, source: "apex", occurredAt: "2026-11-21T12:25:00.000Z", action: "crm.followup.created", actionLabel: `Follow-up created ${n}`,
  entityType: "followup", entityId: CUID_ENTITY, status: null, actor: { kind: "apex", id: CUID_OWNER, name: "Subrat Admin" }, ...over,
});
const OPTIONS = { actors: [], sources: [{ key: "all", label: "All" }], actions: [], entityTypes: [] };

const renderTab = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}><AuditTab userId="u1" /></QueryClientProvider>);
const allAttributes = () => [...document.body.querySelectorAll("*")].flatMap((el) => [...el.attributes].filter((a) => a.name !== "class" && a.name !== "d").map((a) => `${a.name}=${a.value}`)).join("\n");
const recordCells = () => [...document.querySelectorAll('td[data-label="Record"]')].map((td) => td.textContent);

beforeEach(() => {
  jest.clearAllMocks();
  mockEntitlement = { hasWorkspaceAccess: true, actions: ["crm.workspace.open", "crm.audit.view"] };
  auditApi.filterOptions.mockResolvedValue(OPTIONS);
  auditApi.list.mockResolvedValue({ items: [row(1)], nextCursor: null, total: 1, totalCapped: false });
});

describe("Activity Log table", () => {
  it("shows a friendly record type, never an opaque id, in the Record column", async () => {
    auditApi.list.mockResolvedValue({
      items: [
        row(1), row(2, { entityType: "lead", action: "crm.lead.created", actionLabel: "Lead created" }), row(3, { entityType: "master_data", actionLabel: "Master data created" }),
        row(4, { entityType: "lead_column_preference", actionLabel: "Lead columns updated" }), row(5, { entityType: "communication_template", actionLabel: "Template created" }),
        row(6, { entityType: "settings", actionLabel: "Configuration saved" }), row(7, { entityType: "trainer", actionLabel: "Trainer feedback added" }), row(8, { entityType: "some_future_type", actionLabel: "Something happened" }),
      ],
      nextCursor: null, total: 8, totalCapped: false,
    });
    renderTab();
    await screen.findByText("Follow-up created 1");
    expect(recordCells()).toEqual(["Follow-up", "Lead", "Master data", "Lead columns", "Communication template", "CRM configuration", "Trainer", "Some future type"]);
    expect(document.body.textContent).not.toContain(CUID_ENTITY);
    expect(document.body.textContent).not.toMatch(/·\s*cm[a-z0-9]{20,}/);
  });

  it("exposes no identifier through any attribute, tooltip or accessible label either", async () => {
    renderTab();
    await screen.findByText("Follow-up created 1");
    const attributes = allAttributes();
    expect(attributes).not.toContain(CUID_ENTITY);
    expect(attributes).not.toContain(CUID_OWNER);
    expect(screen.getByRole("button", { name: /View details of Follow-up created 1/ })).toBeInTheDocument();
  });

  it("shows safe actor names: a removed or unknown user reads as a neutral label, a former-CRM user keeps their marker", async () => {
    auditApi.list.mockResolvedValue({
      items: [
        row(1, { actor: { kind: "apex", id: CUID_OWNER, name: CUID_OWNER } }),
        row(2, { actor: { kind: "apex", id: CUID_FK, name: "" } }),
        row(3, { actor: { kind: "unknown", name: "Unknown user" } }),
        row(4, { source: "legacy", actor: { kind: "legacy", name: "Ravi Kumar" } }),
        row(5, { actor: { kind: "apex", id: CUID_FK, name: "Maya Manager" } }),
      ],
      nextCursor: null, total: 5, totalCapped: false,
    });
    renderTab();
    await screen.findByText("Follow-up created 1");
    const who = [...document.querySelectorAll('td[data-label="Who"]')].map((td) => td.textContent);
    expect(who).toEqual(["Former CRM member", "Former CRM member", "Unknown user", "Ravi Kumar (former CRM)", "Maya Manager"]);
    expect(document.body.textContent).not.toContain(CUID_OWNER);
  });

  it("makes no extra request to put a name on a record: only the list, the options and (on click) the one detail are asked for", async () => {
    const user = userEvent.setup();
    auditApi.detail.mockResolvedValue({ ...row(1), before: null, after: { title: "Call back" }, metadata: null, ipAddress: null, userAgent: null });
    renderTab();
    await screen.findByText("Follow-up created 1");
    await user.click(screen.getByRole("button", { name: /View details of Follow-up created 1/ }));
    await screen.findByRole("dialog");
    expect(Object.entries(auditApi).filter(([, fn]) => fn.mock.calls.length).map(([name]) => name).sort()).toEqual(["detail", "filterOptions", "list"]);
  });
});

describe("Activity Log detail dialog", () => {
  const open = async (detail: Record<string, unknown>) => {
    const user = userEvent.setup();
    auditApi.detail.mockResolvedValue({ ...row(1), ...detail });
    renderTab();
    await screen.findByText("Follow-up created 1");
    await user.click(screen.getByRole("button", { name: /View details of Follow-up created 1/ }));
    return screen.findByRole("dialog", { name: "Follow-up created 1" });
  };

  it("shows readable fields and values, and never a record id, foreign key, idempotency key or raw field name", async () => {
    const dialog = await open({
      before: null,
      after: { id: CUID_ENTITY, leadId: CUID_FK, ownerId: CUID_OWNER, completedFollowupId: CUID_FK, nextAction: "Send the proposal", followupType: "CALL", isPrimary: true, dueAt: "2026-11-25T06:30:00.000Z", requirementCode: "REQ-2026-0042", color: "#93C5FD" },
      metadata: { idempotencyKey: "abc-123", creationRequestId: CUID_FK, requestId: CUID_FK, channel: "WHATSAPP", storageKey: "voice/abc.webm" },
      ipAddress: "10.0.0.8", userAgent: "Mozilla/5.0",
    });
    const text = dialog.textContent!;
    for (const id of [CUID_ENTITY, CUID_FK, CUID_OWNER, "abc-123", "voice/abc.webm", "#93C5FD", "10.0.0.8", "Mozilla"]) expect(text).not.toContain(id);
    expect(text).not.toMatch(/ownerId|leadId|idempotencyKey|completedFollowupId|creationRequestId|storageKey|nextAction|followupType|isPrimary|dueAt|ipAddress/);
    expect(within(dialog).queryByText("Record")).not.toBeInTheDocument(); // the raw Record id row is gone
    expect(within(dialog).getByText("Follow-up")).toBeInTheDocument();      // friendly record type
    for (const label of ["Next action", "Followup type", "Is primary", "Due at", "Requirement code"]) expect(within(dialog).getByRole("rowheader", { name: label })).toBeInTheDocument();
    expect(within(dialog).getByText("Send the proposal")).toBeInTheDocument();
    expect(within(dialog).getByText("Call")).toBeInTheDocument();            // CALL -> Call
    expect(within(dialog).getByText("Yes")).toBeInTheDocument();             // true -> Yes
    expect(within(dialog).getByText("REQ-2026-0042")).toBeInTheDocument();   // a legitimate business code stays visible
    expect(within(dialog).getByText("Channel")).toBeInTheDocument();
    expect(within(dialog).getByText("Whatsapp")).toBeInTheDocument();
    expect(allAttributes()).not.toContain(CUID_ENTITY);
  });

  it("lists only what changed, with readable before and after values", async () => {
    const dialog = await open({ before: { leadStage: "LEVEL_1", nextAction: "Call", unchangedField: "same" }, after: { leadStage: "LEVEL_2", nextAction: "Call", unchangedField: "same" } });
    const table = within(dialog).getByRole("table");
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Field", "Before", "After"]);
    expect(within(table).getAllByRole("row")).toHaveLength(2); // header + the one changed field
    expect(within(table).getByRole("rowheader", { name: "Lead stage" })).toBeInTheDocument();
    expect(within(table).getByText("Level 1")).toBeInTheDocument();
    expect(within(table).getByText("Level 2")).toBeInTheDocument();
  });

  it("keeps the server's hidden-value markers and their explanation", async () => {
    const dialog = await open({ before: null, after: { email: "[HIDDEN]", note: "ok" }, metadata: { apiKey: "[REDACTED]" } });
    expect(within(dialog).getByText(/marks values your Sales CRM access does not show/)).toBeInTheDocument();
    expect(within(dialog).getByText("[HIDDEN]")).toBeInTheDocument();
    expect(within(dialog).getByText("[REDACTED]")).toBeInTheDocument();
    expect(within(dialog).getByText("API key")).toBeInTheDocument();
  });

  it("falls back to the generic record type and a plain message when nothing safe can be shown", async () => {
    const dialog = await open({ entityType: "some_future_type", before: null, after: { id: CUID_ENTITY, ownerId: CUID_OWNER }, metadata: { requestId: CUID_FK } });
    expect(within(dialog).getByText("Some future type")).toBeInTheDocument();
    expect(within(dialog).getByText("No further details were recorded for this activity.")).toBeInTheDocument();
    expect(dialog.textContent).not.toMatch(new RegExp(`${CUID_ENTITY}|${CUID_OWNER}|${CUID_FK}`));
  });

  it("an out-of-scope record is 'not found', with no identifier and no name", async () => {
    const user = userEvent.setup();
    auditApi.detail.mockRejectedValue({ status: 404, message: "Not found" });
    renderTab();
    await screen.findByText("Follow-up created 1");
    await user.click(screen.getByRole("button", { name: /View details of Follow-up created 1/ }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("outside your audit scope");
    expect(dialog.textContent).not.toContain(CUID_ENTITY);
  });

  it("a historical actor is named safely in the dialog subtitle", async () => {
    const dialog = await open({ actor: { kind: "apex", id: CUID_OWNER, name: CUID_OWNER } });
    expect(dialog.textContent).toContain("Former CRM member");
    expect(dialog.textContent).not.toContain(CUID_OWNER);
  });
});

describe("changed fields", () => {
  it("with no 'before' every field is shown as a value; with one, unchanged fields are left out", () => {
    expect(changesOf(null, { a: "x", b: "y" })).toEqual([{ label: "A", before: null, after: "x" }, { label: "B", before: null, after: "y" }]);
    expect(changesOf({ a: "x", b: "same" }, { a: "z", b: "same" })).toEqual([{ label: "A", before: "x", after: "z" }]);
    expect(changesOf({ gone: "old" }, {})).toEqual([{ label: "Gone", before: "old", after: null }]);
  });
});

describe("production source cannot render ids again", () => {
  const strip = (file: string) => readFileSync(join(__dirname, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

  it("the table and the dialog never reference the record id, ip address, browser or raw payload dumps in what they draw", () => {
    const tab = strip("../components/audit/AuditTab.tsx");
    const dialog = strip("../components/audit/AuditDetailDialog.tsx");
    expect(tab).not.toMatch(/entityId|ipAddress|userAgent|JSON\.stringify/);
    expect(dialog).not.toMatch(/entityId|ipAddress|userAgent/);
    expect(dialog.match(/JSON\.stringify/g)?.length ?? 0).toBe(1); // only the marker check, never a rendered dump
    expect(dialog).not.toMatch(/<pre>/);
    expect(tab).toMatch(/recordTypeLabel\(/);
  });
});
