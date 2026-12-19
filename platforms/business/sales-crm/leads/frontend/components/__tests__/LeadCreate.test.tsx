import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import LeadCreate from "../LeadCreate";
import { api, makeLead, serverError } from "../../__tests__/test-utils";

const mockApi = {
  ...api(),
  checkIdentity: jest.fn(async (): Promise<{
    duplicate: boolean;
    matches?: Array<{ leadId: string; leadName: string; ownerName: string; stage: string }>;
  }> => ({ duplicate: false })),
};
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmLeadsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "Omar Owner", role: "EMPLOYEE" } }),
}));
// The company lookup has its own tests; here it just reports a chosen company.
jest.mock("../CompanyAutocomplete", () => ({
  __esModule: true,
  default: ({ onChange }: { onChange: (v: { companyName: string; companyId?: string }) => void }) => (
    <button type="button" onClick={() => onChange({ companyName: "Acme Corp", companyId: "client-1" })}>pick company</button>
  ),
}));

const field = (label: RegExp | string) => screen.getByText(label).closest("div")!.querySelector("input,select,textarea") as HTMLInputElement;
const typeInto = (label: RegExp | string, value: string) => fireEvent.change(field(label), { target: { value } });

function fillStandard() {
  fireEvent.click(screen.getByText("pick company"));
  typeInto("POC *", "Asha Rao");
  typeInto("Email *", "asha@acme.test");
  typeInto("Phone *", "9000000001");
}
const create = () => fireEvent.click(screen.getByRole("button", { name: /Create Lead/ }));

beforeEach(() => { jest.clearAllMocks(); mockApi.checkIdentity.mockResolvedValue({ duplicate: false }); });

describe("LeadCreate", () => {
  it("warns while typing a LinkedIn URL that is already on a lead, and shows the server's reason on save", async () => {
    mockApi.checkIdentity.mockResolvedValue({ duplicate: true, matches: [{ leadId: "l1", leadName: "Infosys", ownerName: "Harshal", stage: "Level 2" }] });
    const onSave = jest.fn().mockRejectedValueOnce(serverError(409, "A lead with this LinkedIn URL already exists."));
    render(<LeadCreate linkedinMode onCancel={jest.fn()} onSave={onSave} existingLeads={[]} />);
    fireEvent.click(screen.getByText("pick company"));
    typeInto("POC *", "Asha Rao");
    typeInto("LinkedIn ID or URL *", "https://linkedin.com/in/asha");
    expect(await screen.findByRole("alert")).toHaveTextContent("This LinkedIn URL already exists.");
    expect(mockApi.checkIdentity).toHaveBeenCalledWith("https://linkedin.com/in/asha", expect.any(AbortSignal), "linkedin");
    create();
    expect(await screen.findByText("A lead with this LinkedIn URL already exists.")).toBeInTheDocument();
  });
  it('shows authorised duplicate details for optional LinkedIn phone input too', async () => {
    mockApi.checkIdentity.mockResolvedValue({ duplicate: true, matches: [{ leadId: 'l1', leadName: 'Infosys', ownerName: 'Harshal', stage: 'Level 2' }] });
    render(<LeadCreate linkedinMode onCancel={jest.fn()} onSave={jest.fn()} existingLeads={[]} />);
    typeInto('Phone', '8080012966');
    expect(await screen.findByRole('alert')).toHaveTextContent('Infosys');
    expect(screen.getByRole('alert')).toHaveTextContent('Harshal');
    expect(screen.getByRole('alert')).toHaveTextContent('Level 2');
  });
  it('checks the alternate input and keeps the original form values', async () => {
    mockApi.checkIdentity.mockResolvedValue({ duplicate: true, matches: [] });
    render(<LeadCreate onCancel={jest.fn()} onSave={jest.fn()} existingLeads={[]} />);
    typeInto('POC *', 'Asha'); typeInto('Alternate No', '9000000001');
    expect(await screen.findByRole('alert')).toHaveTextContent('This phone number already exists.');
    expect(field('POC *')).toHaveValue('Asha');
    expect(field('Alternate No')).toHaveValue('9000000001');
  });
  it('does not reject an unrelated international number merely because its last ten digits match', async () => {
    const onSave = jest.fn(async () => undefined);
    render(<LeadCreate onCancel={jest.fn()} onSave={onSave} existingLeads={[makeLead({ phone: '+449000000001' })]} />);
    fillStandard(); create();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  });
  it("needs company, POC, email and a 10-digit phone", async () => {
    const onSave = jest.fn();
    render(<LeadCreate onCancel={jest.fn()} onSave={onSave} existingLeads={[]} />);
    create();
    expect(screen.getByText("Company name, POC, Email, and Phone are compulsory.")).toBeInTheDocument();
    fillStandard();
    typeInto("Phone *", "123");
    create();
    expect(screen.getByText("Phone number must contain exactly 10 digits.")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("asks the server whether the phone is already used, and warns while the field is in use", async () => {
    mockApi.checkIdentity.mockResolvedValue({ duplicate: true });
    render(<LeadCreate onCancel={jest.fn()} onSave={jest.fn()} existingLeads={[]} />);
    typeInto("Phone *", "9000000001");
    expect(await screen.findByRole("alert", {}, { timeout: 2000 })).toHaveTextContent("This phone number already exists.");
    expect(mockApi.checkIdentity).toHaveBeenCalledWith(expect.stringMatching(/9000000001$/), expect.any(AbortSignal));
  });

  it("also stops a number that matches a lead it already has loaded", () => {
    const onSave = jest.fn();
    render(<LeadCreate onCancel={jest.fn()} onSave={onSave} existingLeads={[makeLead({ phone: "+919000000001" })]} />);
    fillStandard();
    create();
    expect(screen.getByText(/Repeated lead found: Acme Corp/)).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("saves once with an idempotency key and the Apex field names the server accepts", async () => {
    const onSave = jest.fn(async () => undefined);
    render(<LeadCreate onCancel={jest.fn()} onSave={onSave} existingLeads={[]} />);
    fillStandard();
    create();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [lead, key] = (onSave.mock.calls[0] as unknown) as [any, string];
    expect(lead).toMatchObject({ company: "Acme Corp", companyId: "client-1", poc: "Asha Rao", email: "asha@acme.test", leadStage: "Created", entryType: "STANDARD" });
    expect(lead.phone).toMatch(/9000000001$/);
    expect(key).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it("shows the server's reason when the save fails, keeps the form, and retries with the same key", async () => {
    const onSave = jest.fn()
      .mockRejectedValueOnce(serverError(400, "Phone number must contain 7 to 15 digits"))
      .mockResolvedValueOnce(undefined);
    render(<LeadCreate onCancel={jest.fn()} onSave={onSave} existingLeads={[]} />);
    fillStandard();
    create();
    expect(await screen.findByText("Phone number must contain 7 to 15 digits")).toBeInTheDocument();
    create();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    const keys = onSave.mock.calls.map((call) => (call as unknown[])[1]);
    expect(keys[0]).toBe(keys[1]);
  });

  it("explains a 409 as an existing phone number", async () => {
    const onSave = jest.fn().mockRejectedValueOnce(serverError(409, "Lead already exists"));
    render(<LeadCreate onCancel={jest.fn()} onSave={onSave} existingLeads={[]} />);
    fillStandard();
    create();
    expect(await screen.findByText("A lead with this phone number already exists.")).toBeInTheDocument();
  });

  it("ignores a second click while the first save is running", async () => {
    let finish: () => void = () => undefined;
    const onSave = jest.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    render(<LeadCreate onCancel={jest.fn()} onSave={onSave} existingLeads={[]} />);
    fillStandard();
    create();
    const busy = await screen.findByRole("button", { name: "Creating..." });
    expect(busy).toBeDisabled();
    fireEvent.click(busy);
    expect(onSave).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); });
  });

  it("LinkedIn mode: phone and email are optional, the LinkedIn ID or URL is required, entry type is LINKEDIN", async () => {
    const onSave = jest.fn(async () => undefined);
    render(<LeadCreate onCancel={jest.fn()} onSave={onSave} existingLeads={[]} linkedinMode />);
    expect(screen.getByText("Create LinkedIn Lead")).toBeInTheDocument();
    fireEvent.click(screen.getByText("pick company"));
    typeInto("POC *", "Asha Rao");
    create();
    expect(screen.getByText(/LinkedIn ID or URL are compulsory/)).toBeInTheDocument();
    typeInto("LinkedIn ID or URL *", "in/asha");
    create();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(((onSave.mock.calls[0] as unknown) as [any])[0]).toMatchObject({ entryType: "LINKEDIN", linkedin: "in/asha", phone: "" });
  });
});
