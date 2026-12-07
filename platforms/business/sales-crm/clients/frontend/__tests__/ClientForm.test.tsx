import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ClientForm from "../components/ClientForm";
import { SALES_ACTIONS, clientApi, renderWithQuery, serverError } from "./test-utils";

const mockApi = clientApi();
let mockActions: string[] = SALES_ACTIONS;
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmClientsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));

beforeEach(() => { jest.clearAllMocks(); mockActions = SALES_ACTIONS; });

async function fillValid(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/Company name/), "  Beta Labs ");
  await user.type(screen.getByLabelText(/Industry/), "Retail");
  await user.type(screen.getByLabelText(/Contact full name/), "Ravi Singh");
  await user.type(screen.getByLabelText(/Designation/), "CTO");
  await user.type(screen.getByLabelText(/Work email/), "ravi@beta.test");
}

describe("ClientForm", () => {
  it("is a labelled modal, focuses the first field, and names required fields in text", () => {
    renderWithQuery(<ClientForm onClose={jest.fn()} onSaved={jest.fn()} />);
    const dialog = screen.getByRole("dialog", { name: "Create client account" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByLabelText(/Company name/)).toHaveFocus();
    expect(screen.getByText("Company name (required)")).toBeInTheDocument();
  });

  it("shows a message for every missing required field, wires it to the control, and sends nothing", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ClientForm onClose={jest.fn()} onSaved={jest.fn()} />);
    await user.click(screen.getByRole("button", { name: "Register client and contact" }));
    const company = screen.getByLabelText(/Company name/);
    expect(company).toHaveAttribute("aria-invalid", "true");
    expect(company).toHaveAccessibleDescription("Company name is required");
    expect(screen.getByText("Work email is required")).toBeInTheDocument();
    expect(mockApi.create).not.toHaveBeenCalled();
  });

  it("rejects an invalid email and a website without a protocol", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ClientForm onClose={jest.fn()} onSaved={jest.fn()} />);
    await fillValid(user);
    await user.clear(screen.getByLabelText(/Work email/));
    await user.type(screen.getByLabelText(/Work email/), "nope");
    await user.type(screen.getByLabelText(/Website/), "acme.test");
    await user.click(screen.getByRole("button", { name: "Register client and contact" }));
    expect(screen.getByText("Enter a valid email address")).toBeInTheDocument();
    expect(screen.getByText(/Enter a full web address/)).toBeInTheDocument();
    expect(mockApi.create).not.toHaveBeenCalled();
  });

  it("sends a trimmed payload with the locations as a list and blanks omitted, then reports the saved client", async () => {
    const user = userEvent.setup();
    const onSaved = jest.fn();
    mockApi.create.mockResolvedValue({ id: "c9", companyName: "Beta Labs" });
    renderWithQuery(<ClientForm onClose={jest.fn()} onSaved={onSaved} />);
    await fillValid(user);
    await user.type(screen.getByLabelText(/Operating locations/), "Pune, Mumbai,, Pune");
    await user.click(screen.getByRole("button", { name: "Register client and contact" }));
    expect(mockApi.create).toHaveBeenCalledWith({
      companyName: "Beta Labs", industry: "Retail", classification: "New Client", status: "Prospect", paymentTerms: "Net 30 Days", website: undefined,
      operatingLocations: ["Pune", "Mumbai"], pocFullName: "Ravi Singh", pocDesignation: "CTO", pocEmail: "ravi@beta.test", pocPhone: undefined,
    });
    expect(onSaved).toHaveBeenCalledWith({ id: "c9", companyName: "Beta Labs" });
  });

  it("a duplicate names the field it clashed on, keeps the dialog open and keeps what was typed", async () => {
    const user = userEvent.setup();
    mockApi.create.mockRejectedValue(serverError(409, "A contact with this e-mail address already exists.", { code: "SALES_CRM_DUPLICATE_RECORD", field: "pocEmail" }));
    const onSaved = jest.fn();
    renderWithQuery(<ClientForm onClose={jest.fn()} onSaved={onSaved} />);
    await fillValid(user);
    await user.click(screen.getByRole("button", { name: "Register client and contact" }));
    const email = await screen.findByLabelText(/Work email/);
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(email).toHaveAccessibleDescription("A contact with this e-mail address already exists.");
    expect(email).toHaveValue("ravi@beta.test");
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Register client and contact" })).toBeEnabled();
  });

  it("another server error is shown on the form, and a second click while saving does nothing", async () => {
    const user = userEvent.setup();
    let reject: (reason: unknown) => void = () => undefined;
    mockApi.create.mockImplementation(() => new Promise((_resolve, rej) => { reject = rej; }));
    renderWithQuery(<ClientForm onClose={jest.fn()} onSaved={jest.fn()} />);
    await fillValid(user);
    const save = screen.getByRole("button", { name: "Register client and contact" });
    await user.click(save);
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Saving…" }));
    expect(mockApi.create).toHaveBeenCalledTimes(1);
    reject(serverError(500, "boom"));
    expect(await screen.findByRole("alert")).toHaveTextContent("The server had a problem");
  });

  it("Escape keeps the form open, × closes it, and it closes itself if the person loses clients.manage while it is open", async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    const { rerenderWithQuery } = renderWithQuery(<ClientForm onClose={onClose} onSaved={jest.fn()} />);
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    mockActions = ["clients.view"];
    rerenderWithQuery(<ClientForm onClose={onClose} onSaved={jest.fn()} />);
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(within(document.body).queryAllByRole("dialog").length).toBeLessThanOrEqual(1);
  });
});
