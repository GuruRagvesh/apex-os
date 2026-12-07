import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import CommunicationHistory from "../CommunicationHistory";
import ActivityTab from "../ActivityTab";

const mockComms = { history: jest.fn(), detail: jest.fn() };
jest.mock("@apex/shared-auth", () => ({ api: {}, unwrap: (v: unknown) => v }));
jest.mock("@apex/sales-crm-shared/api", () => ({
  ...jest.requireActual("@apex/sales-crm-shared/api"),
  salesCrmCommunicationsApi: new Proxy({}, { get: (_t, key: string) => (mockComms as any)[key] }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "Admin", role: "ADMIN" } }),
}));
jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: jest.fn() }), usePathname: () => "/sales-crm/leads/l1" }));

const record = (id: string, over: Record<string, unknown> = {}) => ({
  id, leadId: "l1", channel: "email", status: "logged_not_sent", statusLabel: "Logged only — not sent", mode: "LOG_ONLY",
  subject: `Subject ${id}`, body: `Body ${id}`, destination: { class: "lead_email", masked: "a***@a***.test" },
  template: { id: "tpl_1", revision: 2, edited: false, available: true }, contentHash: "h", followupId: null,
  actor: { id: "u1", name: "Uma Owner" }, loggedAt: "2026-11-18T08:00:00.000Z", redacted: false, ...over,
});

beforeEach(() => jest.clearAllMocks());

describe("CommunicationHistory", () => {
  it("shows channel, actor, time, template status and the log-only badge, with no edit or delete control", async () => {
    mockComms.history.mockResolvedValue({ items: [record("a1"), record("a2", { template: { id: null, revision: null, edited: false, available: false } }), record("a3", { template: { id: "tpl_gone", revision: 1, edited: false, available: false } })], nextCursor: null });
    render(<CommunicationHistory leadId="l1" />);
    expect(await screen.findByText("Template revision 2", { exact: false })).toBeInTheDocument();
    expect(screen.getByText(/Manual message/)).toBeInTheDocument();
    expect(screen.getByText(/Template no longer available/)).toBeInTheDocument();
    expect(screen.getAllByText("Logged only — not sent")).toHaveLength(3);
    expect(screen.getAllByText(/Uma Owner/)).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /edit|delete|remove/i })).not.toBeInTheDocument();
    expect(mockComms.history).toHaveBeenCalledWith("l1", { limit: 20 }, expect.any(AbortSignal));
  });

  it("respects server redaction: 'Details hidden', no view control, nothing reconstructed", async () => {
    mockComms.history.mockResolvedValue({ items: [record("r1", { redacted: true, subject: null, body: null, destination: { class: "lead_email", masked: null } })], nextCursor: null });
    render(<CommunicationHistory leadId="l1" />);
    expect(await screen.findByText("Details hidden")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /View message/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/a\*\*\*/)).not.toBeInTheDocument();
  });

  it("pages with the keyset cursor (Load more) without duplicating records", async () => {
    mockComms.history
      .mockResolvedValueOnce({ items: [record("a1"), record("a2")], nextCursor: "a2" })
      .mockResolvedValueOnce({ items: [record("a2"), record("a3")], nextCursor: null });
    render(<CommunicationHistory leadId="l1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Load more" }));
    await screen.findByText("Subject a3");
    expect(mockComms.history).toHaveBeenLastCalledWith("l1", { limit: 20, cursor: "a2" }, expect.any(AbortSignal));
    expect(screen.getAllByText(/^Subject a/)).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("opens the detail through R7; a detail redacted by the server stays hidden", async () => {
    mockComms.history.mockResolvedValue({ items: [record("a1"), record("a2")], nextCursor: null });
    mockComms.detail.mockResolvedValueOnce({ record: record("a1", { body: "Full body from R7" }) }).mockResolvedValueOnce({ record: record("a2", { redacted: true, body: null }) });
    render(<CommunicationHistory leadId="l1" />);
    const [first, second] = await screen.findAllByRole("button", { name: "View message" });
    fireEvent.click(first);
    expect(await screen.findByText("Full body from R7", { exact: false })).toBeInTheDocument();
    expect(mockComms.detail).toHaveBeenCalledWith("l1", "a1", expect.any(AbortSignal));
    fireEvent.click(second);
    await waitFor(() => expect(screen.getAllByText("Details hidden").length).toBeGreaterThan(0));
  });

  it("reloads when refreshKey changes (a new message was logged)", async () => {
    mockComms.history.mockResolvedValue({ items: [], nextCursor: null });
    const { rerender } = render(<CommunicationHistory leadId="l1" refreshKey={0} />);
    await screen.findByText(/No messages logged/);
    rerender(<CommunicationHistory leadId="l1" refreshKey={1} />);
    await waitFor(() => expect(mockComms.history).toHaveBeenCalledTimes(2));
  });
});

describe("ActivityTab: logged communication records", () => {
  const base = { dateTime: "2026-11-18T08:00:00.000Z", comment: "Subject line", stage: "Cold" as any, createdBy: "u1" };
  it("badges WP-19 records, hides their structured details, and offers no edit or delete even to an admin", () => {
    render(
      <ActivityTab
        currentStage={"Cold" as any}
        activities={[
          { ...base, id: "c1", activityType: "Email Logged", stageDetails: { destination: { class: "lead_email" } } as any },
          { ...base, id: "c2", activityType: "WhatsApp Sent", comment: "Migrated" },
          { ...base, id: "n1", activityType: "Call", comment: "Normal call" },
        ]}
        onEditActivity={jest.fn()}
        onDeleteActivity={jest.fn()}
      />,
    );
    expect(screen.getAllByText("Logged only — not sent")).toHaveLength(1);
    // Only the ordinary call keeps its edit and delete controls.
    expect(screen.getAllByRole("button", { name: "Edit" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Delete" })).toHaveLength(1);
    expect(screen.queryByText("destination")).not.toBeInTheDocument();
  });

  it("never renders internal activity identifiers or idempotency keys", () => {
    render(
      <ActivityTab
        currentStage={"Cold" as any}
        activities={[{
          ...base,
          id: "n2",
          activityType: "Created",
          stageDetails: { idempotencyKey: "secret-key", completedFollowupId: "followup-internal", businessContext: "Visible detail" } as any,
        }]}
      />,
    );
    expect(screen.queryByText("idempotencyKey")).not.toBeInTheDocument();
    expect(screen.queryByText("secret-key")).not.toBeInTheDocument();
    expect(screen.queryByText("completedFollowupId")).not.toBeInTheDocument();
    expect(screen.queryByText("followup-internal")).not.toBeInTheDocument();
    expect(screen.getByText("Business context")).toBeInTheDocument();
    expect(screen.getByText("Visible detail")).toBeInTheDocument();
  });
});
