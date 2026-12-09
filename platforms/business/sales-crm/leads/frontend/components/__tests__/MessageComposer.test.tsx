import { readFileSync } from "fs";
import { join } from "path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import MessageComposer from "../MessageComposer";
import { chooseOption, optionLabels, optionStates, selectedLabel } from "@apex/shared-ui/testing/select-helpers";

// The composer talks only to salesCrmCommunicationsApi; everything else in the API surface is the real module.
const mockComms = {
  context: jest.fn(),
  templates: jest.fn(),
  preview: jest.fn(),
  dispatch: jest.fn(),
  history: jest.fn(),
  detail: jest.fn(),
  status: jest.fn(),
};
let mockAccess: { entitlement: { actions: string[] } | null; userId: string | null } = { entitlement: { actions: ["leads.view", "leads.activity.create"] }, userId: "u1" };
const mockListeners = new Set<() => void>();
jest.mock("@apex/shared-auth", () => ({ api: {}, unwrap: (v: unknown) => v }));
jest.mock("@apex/sales-crm-shared/api", () => {
  const actual = jest.requireActual("@apex/sales-crm-shared/api");
  const React = jest.requireActual("react");
  return {
    ...actual,
    salesCrmCommunicationsApi: new Proxy({}, { get: (_t, key: string) => (mockComms as any)[key] }),
    useSalesCrmAccess: (selector: (state: any) => unknown) => {
      const [, force] = React.useReducer((n: number) => n + 1, 0);
      React.useEffect(() => { mockListeners.add(force); return () => { mockListeners.delete(force); }; }, []);
      return selector(mockAccess);
    },
  };
});
const setAccess = (next: typeof mockAccess) => { mockAccess = next; act(() => { mockListeners.forEach((l) => l()); }); };

const CONTEXT = {
  mode: "LOG_ONLY",
  statusLabel: "Logged only — not sent",
  canDispatch: true,
  channels: [],
  destinations: {
    email: [{ ref: "lead.email", class: "lead_email", label: "Lead email", masked: "a***@a***.test", valid: true }],
    whatsapp: [
      { ref: "lead.phone", class: "lead_phone", label: "Lead phone", masked: "******0001", valid: true },
      { ref: "lead.alternatePhone", class: "lead_alternate_phone", label: "Alternate phone", masked: null, valid: false },
    ],
    teams: [],
  },
  teamsRecipientsAllowed: true,
};
const TEMPLATES = [
  { id: "tpl_intro", name: "Intro", channel: "email", category: "intro", subject: "Hello {{contact_person}}", body: "Dear {{contact_person}}", revision: 3, placeholders: [{ key: "contact_person", sensitivity: "normal" }] },
  { id: "tpl_prop", name: "Proposal", channel: "email", category: "proposal", subject: "Proposal", body: "Value {{deal_value}}", revision: 1, placeholders: [{ key: "deal_value", sensitivity: "money" }] },
];
const okPreview = (over: Record<string, unknown> = {}) => ({
  channel: "email", subject: "Hello Asha", body: "Dear Asha", length: 9, limit: 5000, placeholders: [], hiddenPlaceholders: [], unavailablePlaceholders: [], emptyPlaceholders: [],
  unknownPlaceholders: [], template: { id: "tpl_intro", revision: 3, stale: false, edited: false }, mode: "LOG_ONLY", canDispatch: true, statusLabel: "Logged only — not sent", ...over,
});
const dispatched = (over: Record<string, unknown> = {}) => ({
  record: { id: "act1", leadId: "l1", channel: "email", status: "logged_not_sent", statusLabel: "Logged only — not sent", mode: "LOG_ONLY", subject: "Hello Asha", body: "Dear Asha", destination: { class: "lead_email", masked: "a***@a***.test" }, template: { id: "tpl_intro", revision: 3, edited: false, available: true }, contentHash: "h", followupId: null, actor: { id: "u1", name: "Uma" }, loggedAt: "2026-11-18T08:00:00.000Z", redacted: false },
  status: "logged_not_sent", label: "Logged only — not sent", followup: null, idempotentReplay: false, ...over,
});
const serverError = (status: number, code: string, keys?: string[]) => ({ status, code, message: "server text", ...(keys ? { keys } : {}) });

beforeEach(() => {
  jest.clearAllMocks();
  mockAccess = { entitlement: { actions: ["leads.view", "leads.activity.create"] }, userId: "u1" };
  mockComms.context.mockResolvedValue(CONTEXT);
  mockComms.templates.mockImplementation(async (channel: string) => ({ templates: TEMPLATES.filter((t) => t.channel === channel) }));
  mockComms.preview.mockResolvedValue(okPreview());
  mockComms.dispatch.mockResolvedValue(dispatched());
});

const open = (props: Partial<React.ComponentProps<typeof MessageComposer>> = {}) => {
  const onClose = jest.fn();
  const onLogged = jest.fn();
  render(<MessageComposer leadId="l1" leadName="Acme" onClose={onClose} onLogged={onLogged} {...props} />);
  return { onClose, onLogged };
};
const chooseTemplate = async (name: string) => {
  await waitFor(() => expect(optionLabels(screen.getByLabelText("Template"))).toContain(name));
  chooseOption(screen.getByLabelText("Template"), name);
};
const review = async () => {
  await waitFor(() => expect(screen.getByRole("button", { name: "Review message" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Review message" }));
};

describe("MessageComposer: log-only wording and destinations", () => {
  it("says Logged only — not sent, offers Log message, and shows masked destinations only", async () => {
    open();
    expect(screen.getByRole("dialog", { name: "Message Acme" })).toBeInTheDocument();
    expect(screen.getAllByText(/Logged only — not sent/).length).toBeGreaterThan(0);
    expect(screen.getByText(/nothing is delivered by email, WhatsApp or Teams/)).toBeInTheDocument();
    await waitFor(() => expect(optionLabels(screen.getByLabelText("Lead email"))).toContainEqual(expect.stringMatching(/a\*\*\*@a\*\*\*\.test/)));
    expect(screen.queryByText(/asha@acme/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /send/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(mockComms.context).toHaveBeenCalledWith("l1", undefined, expect.any(AbortSignal));
  });
});

describe("MessageComposer: email with a template", () => {
  it("lists active templates, previews on the server with id and exact revision, and logs with one idempotency key", async () => {
    const { onLogged } = open();
    await chooseTemplate("Intro");
    await waitFor(() => expect(mockComms.preview).toHaveBeenCalledWith("l1", expect.objectContaining({ channel: "email", destinationRef: "lead.email", templateId: "tpl_intro", templateRevision: 3 }), expect.any(AbortSignal)));
    // Unedited template text is not sent: the server renders the template itself.
    expect(mockComms.preview.mock.calls.at(-1)[1]).not.toHaveProperty("body");
    expect(await screen.findByText("Dear Asha")).toBeInTheDocument();
    await review();
    expect(screen.getByText("Confirm: log this message (not sent)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Log message" }));
    await screen.findByText("Email message logged");
    const [leadId, body, key] = mockComms.dispatch.mock.calls[0];
    expect(leadId).toBe("l1");
    expect(body).toMatchObject({ channel: "email", destinationRef: "lead.email", templateId: "tpl_intro", templateRevision: 3, confirm: true });
    expect(key).toMatch(/^comm-/);
    expect(onLogged).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText("Logged only — not sent").length).toBeGreaterThan(0);
  });

  it("filters templates by category", async () => {
    open();
    await chooseTemplate("Intro");
    chooseOption(screen.getByLabelText("Template category"), "Proposal");
    const options = optionLabels(screen.getByLabelText("Template"));
    expect(options).toEqual(["No template (write a message)", "Proposal"]);
  });

  it("an edited template sends the edit and still previews on the server", async () => {
    open();
    await chooseTemplate("Intro");
    fireEvent.change(screen.getByLabelText("Message *"), { target: { value: "Hi {{contact_person}}, edited" } });
    await waitFor(() => expect(mockComms.preview).toHaveBeenLastCalledWith("l1", expect.objectContaining({ templateId: "tpl_intro", templateRevision: 3, body: "Hi {{contact_person}}, edited" }), expect.any(AbortSignal)));
  });
});

describe("MessageComposer: placeholder refusals keep Review disabled", () => {
  it.each([
    ["hidden", { hiddenPlaceholders: ["deal_value"], canDispatch: false }, /Hidden from you: \{\{deal_value\}\}/],
    ["unavailable", { unavailablePlaceholders: ["meeting_link"], canDispatch: false }, /Not available in Apex yet: \{\{meeting_link\}\}/],
    ["empty", { emptyPlaceholders: ["deal_value"], canDispatch: false }, /Empty on this lead: \{\{deal_value\}\}/],
  ])("%s placeholders", async (_label, over, text) => {
    mockComms.preview.mockResolvedValue(okPreview(over));
    open();
    await chooseTemplate("Proposal");
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review message" })).toBeDisabled();
  });

  it("manual text with a placeholder is refused in the browser and never previewed", async () => {
    open();
    await waitFor(() => expect(mockComms.templates).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText("Subject *"), { target: { value: "Hi" } });
    fireEvent.change(screen.getByLabelText("Message *"), { target: { value: "Hi {{email}}" } });
    expect(await screen.findByText(/Placeholders can only be used with a template/)).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 500));
    expect(mockComms.preview).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Review message" })).toBeDisabled();
  });

  it("a server placeholder error on dispatch returns to the composer with keys only", async () => {
    mockComms.dispatch.mockRejectedValue(serverError(400, "SALES_CRM_COMMUNICATION_PLACEHOLDER_EMPTY", ["deal_value"]));
    open();
    await chooseTemplate("Intro");
    await review();
    fireEvent.click(screen.getByRole("button", { name: "Log message" }));
    expect(await screen.findByText(/Some details this message uses are empty on the lead.*\{\{deal_value\}\}/)).toBeInTheDocument();
    expect(screen.queryByText("server text")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review message" })).toBeInTheDocument();
  });
});

describe("MessageComposer: stale and inactive templates", () => {
  it("a stale template on preview reloads the templates, selects the new revision and previews again", async () => {
    mockComms.preview.mockRejectedValueOnce(serverError(409, "SALES_CRM_TEMPLATE_STALE"));
    const updated = { ...TEMPLATES[0], revision: 4, body: "Dear {{contact_person}}, new" };
    open();
    await chooseTemplate("Intro");
    mockComms.templates.mockResolvedValue({ templates: [updated, TEMPLATES[1]] });
    expect(await screen.findByText("This template changed. Review the updated preview.")).toBeInTheDocument();
    await waitFor(() => expect(mockComms.preview).toHaveBeenLastCalledWith("l1", expect.objectContaining({ templateId: "tpl_intro", templateRevision: 4 }), expect.any(AbortSignal)));
  });

  it("a template made inactive before dispatch clears the selection and asks for another", async () => {
    mockComms.dispatch.mockRejectedValueOnce(serverError(409, "SALES_CRM_TEMPLATE_INACTIVE"));
    open();
    await chooseTemplate("Intro");
    await review();
    mockComms.templates.mockResolvedValue({ templates: [TEMPLATES[1]] });
    fireEvent.click(screen.getByRole("button", { name: "Log message" }));
    expect(await screen.findByText(/This template is no longer active/)).toBeInTheDocument();
    expect(selectedLabel(screen.getByLabelText("Template"))).toBe("No template (write a message)");
  });
});

describe("MessageComposer: idempotency", () => {
  it("a double click sends once; a timeout then retry reuses the same key; a replay shows success once", async () => {
    let reject!: (e: unknown) => void;
    mockComms.dispatch.mockImplementationOnce(() => new Promise((_resolve, r) => { reject = r; }));
    mockComms.dispatch.mockResolvedValueOnce(dispatched({ idempotentReplay: true }));
    const { onLogged } = open();
    await chooseTemplate("Intro");
    await review();
    const logButton = screen.getByRole("button", { name: "Log message" });
    fireEvent.click(logButton);
    fireEvent.click(logButton);
    expect(mockComms.dispatch).toHaveBeenCalledTimes(1);
    await act(async () => { reject(Object.assign(new Error("timeout of 30000ms exceeded"), { code: "ECONNABORTED" })); });
    expect(await screen.findByText(/Retry safely: the same attempt will not be recorded twice/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry log message" }));
    await screen.findByText("Email message logged");
    expect(mockComms.dispatch).toHaveBeenCalledTimes(2);
    expect(mockComms.dispatch.mock.calls[0][2]).toBe(mockComms.dispatch.mock.calls[1][2]);
    expect(mockComms.dispatch.mock.calls[0][1]).toEqual(mockComms.dispatch.mock.calls[1][1]);
    expect(onLogged).toHaveBeenCalledTimes(1);
  });

  it("going back without changes keeps the key; changing the message makes a new attempt and key", async () => {
    mockComms.dispatch.mockRejectedValueOnce(Object.assign(new Error("Network Error"), { code: "ERR_NETWORK" }));
    open();
    await chooseTemplate("Intro");
    await review();
    fireEvent.click(screen.getByRole("button", { name: "Log message" }));
    await screen.findByText(/Retry safely/);
    const firstKey = mockComms.dispatch.mock.calls[0][2];
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await review();
    fireEvent.click(screen.getByRole("button", { name: "Log message" }));
    await screen.findByText("Email message logged");
    expect(mockComms.dispatch.mock.calls[1][2]).toBe(firstKey);
  });

  it("an edited message after going back uses a new key", async () => {
    mockComms.dispatch.mockRejectedValueOnce(Object.assign(new Error("Network Error"), { code: "ERR_NETWORK" }));
    open();
    await chooseTemplate("Intro");
    await review();
    fireEvent.click(screen.getByRole("button", { name: "Log message" }));
    await screen.findByText(/Retry safely/);
    const firstKey = mockComms.dispatch.mock.calls[0][2];
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.change(screen.getByLabelText("Message *"), { target: { value: "Different {{contact_person}}" } });
    await review();
    fireEvent.click(screen.getByRole("button", { name: "Log message" }));
    await screen.findByText("Email message logged");
    expect(mockComms.dispatch.mock.calls[1][2]).not.toBe(firstKey);
  });
});

describe("MessageComposer: channels", () => {
  it("WhatsApp has no subject and uses a masked phone destination", async () => {
    mockComms.preview.mockResolvedValue(okPreview({ channel: "whatsapp", subject: null, body: "Reminder", template: null }));
    open();
    fireEvent.click(screen.getByRole("tab", { name: "WhatsApp" }));
    expect(screen.queryByLabelText(/Subject/)).not.toBeInTheDocument();
    await waitFor(() => expect(optionLabels(screen.getByLabelText("WhatsApp number"))).toContainEqual(expect.stringMatching(/Lead phone — \*{6}0001/)));
    expect(optionStates(screen.getByLabelText("WhatsApp number")).find((o) => /Alternate phone \(not valid\)/.test(o.label))).toMatchObject({ disabled: true });
    fireEvent.change(screen.getByLabelText("Message *"), { target: { value: "Reminder" } });
    await review();
    fireEvent.click(screen.getByRole("button", { name: "Log message" }));
    await waitFor(() => expect(mockComms.dispatch).toHaveBeenCalled());
    expect(mockComms.dispatch.mock.calls[0][1]).toEqual({ channel: "whatsapp", destinationRef: "lead.phone", body: "Reminder", confirm: true });
  });

  it("Teams uses internal ids only", async () => {
    mockComms.preview.mockResolvedValue(okPreview({ channel: "teams", subject: "Handoff", body: "Take this lead", template: null }));
    open();
    fireEvent.click(screen.getByRole("tab", { name: "Teams" }));
    expect(screen.getByText(/Apex user, team or department ids only/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Recipient 1 Apex id"), { target: { value: "u2" } });
    fireEvent.click(screen.getByRole("button", { name: "Add recipient" }));
    chooseOption(screen.getByLabelText("Recipient 2 type"), "Team");
    fireEvent.change(screen.getByLabelText("Recipient 2 Apex id"), { target: { value: "t1" } });
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Handoff" } });
    fireEvent.change(screen.getByLabelText("Message *"), { target: { value: "Take this lead" } });
    await review();
    expect(screen.getByText("2 internal recipients")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Log message" }));
    await waitFor(() => expect(mockComms.dispatch).toHaveBeenCalled());
    expect(mockComms.dispatch.mock.calls[0][1]).toEqual({ channel: "teams", recipients: [{ type: "user", id: "u2" }, { type: "team", id: "t1" }], subject: "Handoff", body: "Take this lead", confirm: true });
  });
});

describe("MessageComposer: follow-up", () => {
  const fill = (date: string, time: string, action: string) => {
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: date } });
    fireEvent.change(screen.getByLabelText("Time"), { target: { value: time } });
    fireEvent.change(screen.getByLabelText("Next action"), { target: { value: action } });
  };

  it("refuses a past follow-up and a missing time before confirmation", async () => {
    open();
    await chooseTemplate("Intro");
    fill("2020-01-01", "10:00", "Call");
    expect(await screen.findByText("The follow-up must be in the future.")).toBeInTheDocument();
    fill("2030-01-01", "", "Call");
    expect(await screen.findByText(/Add both a follow-up date and time/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review message" })).toBeDisabled();
  });

  it("sends a valid follow-up and shows the created follow-up in the result", async () => {
    mockComms.dispatch.mockResolvedValue(dispatched({ followup: { id: "fu1", dueAt: "2030-01-01T04:30:00.000Z", nextAction: "Call back", type: "Follow-up" } }));
    open();
    await chooseTemplate("Intro");
    fill("2030-01-01", "10:00", "Call back");
    await review();
    fireEvent.click(screen.getByRole("button", { name: "Log message" }));
    expect(await screen.findByText(/Follow-up scheduled: .* — Call back/)).toBeInTheDocument();
    expect(mockComms.dispatch.mock.calls[0][1].followup).toEqual({ dueAt: new Date("2030-01-01T10:00").toISOString(), nextAction: "Call back" });
  });
});

describe("MessageComposer: session and access", () => {
  it("closes on an account switch", async () => {
    const { onClose } = open();
    setAccess({ entitlement: { actions: ["leads.activity.create"] }, userId: "someone-else" });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("closes when leads.activity.create is revoked while open", async () => {
    const { onClose } = open();
    setAccess({ entitlement: { actions: ["leads.view"] }, userId: "u1" });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("a 403 on dispatch drops the lead content and shows the access message", async () => {
    mockComms.dispatch.mockRejectedValue(serverError(403, "SALES_CRM_ACTION_REQUIRED"));
    open();
    await chooseTemplate("Intro");
    await review();
    fireEvent.click(screen.getByRole("button", { name: "Log message" }));
    expect(await screen.findByText("You no longer have access to message this lead.")).toBeInTheDocument();
    expect(screen.queryByText("Dear Asha")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Log message" })).not.toBeInTheDocument();
  });

  it("an archived or inaccessible lead (404 on context) shows the lead message and nothing else", async () => {
    mockComms.context.mockRejectedValue({ status: 404, message: "Lead not found" });
    open();
    expect(await screen.findByText("This lead is no longer available.")).toBeInTheDocument();
  });

  it("DISABLED mode says so and never allows Review", async () => {
    mockComms.context.mockResolvedValue({ ...CONTEXT, mode: "DISABLED", canDispatch: false });
    open();
    expect(await screen.findByText(/Messaging is turned off/)).toBeInTheDocument();
    await chooseTemplate("Intro");
    await waitFor(() => expect(mockComms.preview).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "Review message" })).toBeDisabled();
  });

  it("aborts its requests when it closes", async () => {
    mockComms.context.mockImplementation(() => new Promise(() => {}));
    const { unmount } = render(<MessageComposer leadId="l1" onClose={() => {}} />);
    const signal: AbortSignal = mockComms.context.mock.calls[0][2];
    unmount();
    expect(signal.aborted).toBe(true);
  });

  it("Escape keeps the composer open (focus is inside it); × closes it", async () => {
    const { onClose } = open();
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe("WP-19 composer files: no outbound behaviour", () => {
  it.each(["MessageComposer.tsx", "CommunicationTemplatePicker.tsx", "CommunicationHistory.tsx"])("%s has no fetch, axios, window.open, deep link or provider", (file) => {
    const source = readFileSync(join(__dirname, "..", file), "utf8").replace(/\/\/.*$/gm, "");
    expect(source).not.toMatch(/\bfetch\(|axios|XMLHttpRequest|WebSocket|window\.open|location\.href|mailto:|wa\.me|whatsapp\.com|msteams:|teams\.microsoft|graph\.|sendBeacon|process\.env|dangerouslySetInnerHTML/i);
    expect(source).not.toMatch(/@apex\/shared-auth/);
  });
});
