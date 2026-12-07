import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Integrations from "../Integrations";

const status = jest.fn();

jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmCommunicationsApi: { status: (...args: unknown[]) => status(...args) },
}));

const response = (mode: "DISABLED" | "LOG_ONLY" | "LIVE" = "LOG_ONLY") => ({
  mode,
  reason: mode === "DISABLED" ? "disabled" : mode === "LIVE" ? "live_not_available" : "default",
  statusLabel: "Logged only — not sent",
  liveDeliveryAvailable: false,
  channels: ["email", "whatsapp", "teams"].map((channel) => ({
    channel,
    label: channel === "email" ? "Email" : channel === "whatsapp" ? "WhatsApp" : "Teams",
    mode,
    liveAvailable: false,
    configured: "not_applicable",
  })),
});

function renderPanel(userId = "u1") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}><Integrations userId={userId} /></QueryClientProvider>);
}

beforeEach(() => jest.clearAllMocks());

describe("WP-19 integration status settings", () => {
  it("shows LOG_ONLY accurately for all three channels without provider controls", async () => {
    status.mockResolvedValue(response());
    renderPanel();
    expect(await screen.findByText("Communication integrations")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Messages are logged in CRM and are not sent");
    const region = screen.getByLabelText("Communication channel status");
    for (const label of ["Outlook Email Integration", "WhatsApp Business", "Teams Internal Messaging"]) {
      const card = within(region).getByRole("heading", { name: label }).closest("section")!;
      expect(card).toHaveTextContent("Log only");
      expect(card).toHaveTextContent("Not available in this build");
      expect(card).not.toHaveTextContent("Logged only — not sent");
    }
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(document.body.textContent).not.toMatch(/API[_ ]?KEY|SECRET|WEBHOOK|MICROSOFT_|META_|missing env/i);
  });

  it("shows DISABLED without implying that delivery is configured", async () => {
    status.mockResolvedValue(response("DISABLED"));
    renderPanel();
    await screen.findByText("Communication integrations");
    expect(screen.getByRole("status")).toHaveTextContent("Messaging is turned off");
    expect(screen.getAllByText("Disabled").length).toBeGreaterThanOrEqual(4);
    expect(screen.getAllByText("Not available in this build")).toHaveLength(3);
  });

  it("fails a defensive LIVE response closed to log-only wording", async () => {
    status.mockResolvedValue(response("LIVE"));
    renderPanel();
    await screen.findByText("Communication integrations");
    expect(screen.getByRole("status")).toHaveTextContent("Messages are logged in CRM and are not sent");
    expect(screen.queryByText(/delivery enabled|connected|ready to send/i)).toBeNull();
    expect(screen.getAllByText("Not available in this build")).toHaveLength(3);
  });

  it("handles a malformed response safely and still never exposes configuration", async () => {
    status.mockResolvedValue({ mode: "unknown", channels: null, credentialName: "must-not-render" });
    renderPanel();
    await screen.findByText("Communication integrations");
    expect(screen.getByRole("status")).toHaveTextContent("Messages are logged in CRM and are not sent");
    expect(screen.getByRole("heading", { name: "Outlook Email Integration" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "WhatsApp Business" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Teams Internal Messaging" })).toBeInTheDocument();
    expect(screen.queryByText("must-not-render")).toBeNull();
  });

  it("offers a safe retry after a network failure", async () => {
    const user = userEvent.setup();
    status.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(response());
    renderPanel();
    expect(await screen.findByText("Integration status could not be loaded")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText("Communication integrations")).toBeInTheDocument();
    expect(status).toHaveBeenCalledTimes(2);
  });

  it.each([
    [401, /session expired/i],
    [403, /do not have access/i],
  ])("fails closed for status %s", async (httpStatus, message) => {
    status.mockRejectedValue({ status: httpStatus, message });
    renderPanel();
    expect(await screen.findByText("Integration status is unavailable")).toBeInTheDocument();
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.queryByText("Communication integrations")).toBeNull();
  });

  it("uses an account-scoped query key, so a remount reads status again", async () => {
    status.mockResolvedValue(response());
    const first = renderPanel("u1");
    await screen.findByText("Communication integrations");
    first.unmount();
    renderPanel("u2");
    await waitFor(() => expect(status).toHaveBeenCalledTimes(2));
  });
});
