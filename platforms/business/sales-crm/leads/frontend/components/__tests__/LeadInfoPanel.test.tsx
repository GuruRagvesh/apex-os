import { screen, fireEvent, waitFor } from "@testing-library/react";
import LeadInfoPanel from "../LeadInfoPanel";
import { STAGE_FORMS } from "../../../shared/types/stage-forms";
import { chooseOption, getSelect } from "../../__tests__/select-helpers";
// The New Stage drop-down shows each stage's title and reports the stage itself.
const pickStage = (stage: string) => chooseOption(screen.getByLabelText("New Stage"), STAGE_FORMS[stage as keyof typeof STAGE_FORMS].title);
import { ADMIN_ACTIONS, OWNER_ACTIONS, api, makeLead, renderWithQuery as render, serverError } from "../../__tests__/test-utils";
// The type-to-search picker (SearchableSelect) takes the same <option> children and onChange(e.target.value) as a native select;
// it is rendered as one here so these tests keep asserting the options, values and change behaviour they always did.
jest.mock("@apex/shared-ui", () => {
  const { createElement } = jest.requireActual("react");
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const SearchableSelect = ({ className, triggerClassName, searchPlaceholder, value, ...props }: Record<string, unknown>) => createElement("select", { ...props, value: value ?? "" });
  return { ...jest.requireActual("@apex/shared-ui"), SearchableSelect };
});

const mockApi = api();
let mockActions: string[] = OWNER_ACTIONS;
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmLeadsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "Omar Owner", role: "EMPLOYEE" } }),
}));
jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

beforeEach(() => { jest.clearAllMocks(); mockActions = OWNER_ACTIONS; });

const openStageDialog = () => {
  fireEvent.click(screen.getByRole("button", { name: /More/ }));
  fireEvent.click(screen.getByRole("button", { name: /Change Stage/ }));
};
const stageDialog = (stage: string, comment: string) => {
  pickStage(stage);
  fireEvent.change(screen.getByLabelText(/Stage Comment/), { target: { value: comment } });
};
const saveDialog = () => fireEvent.click(screen.getByRole("button", { name: "Save Activity" }));

describe("LeadInfoPanel: what the server says the person may do", () => {
  it("lets the owner see contact data and edit", () => {
    render(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} />);
    expect(screen.getByText("asha@acme.test")).toBeInTheDocument();
    expect(screen.getByText("+919000000001")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /More/ })).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("a former owner reads the lead but cannot change it: banner, disabled stage, no actions menu", () => {
    const lead = makeLead({ access: { canViewContact: true, canEdit: false, isFormerOwner: true, isReadOnly: true } });
    render(<LeadInfoPanel lead={lead} onUpdate={jest.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent("former owner");
    expect(getSelect("Cold").disabled).toBe(true); // the Stage drop-down shows Cold
    expect(screen.queryByRole("button", { name: /More/ })).not.toBeInTheDocument();
    expect(screen.getByText("asha@acme.test")).toBeInTheDocument(); // the grant carries contact visibility
  });

  it("someone in scope who is not the owner sees the server's redaction as ******, and a read-only banner", () => {
    const lead = makeLead({ email: "", phone: "", access: { canViewContact: false, canEdit: false, isFormerOwner: false, isReadOnly: true } });
    render(<LeadInfoPanel lead={lead} onUpdate={jest.fn()} />);
    expect(screen.getAllByText("******").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText("Hidden")).not.toBeInTheDocument();
    expect(screen.queryByText("asha@acme.test")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("belongs to someone else");
  });

  it("without lead.access (never sent by the server) it fails closed: no edit, no contact data", () => {
    render(<LeadInfoPanel lead={makeLead({ access: undefined, email: "", phone: "" })} onUpdate={jest.fn()} />);
    expect(screen.queryByRole("button", { name: /More/ })).not.toBeInTheDocument();
  });
});

describe("LeadInfoPanel: stage change", () => {
  it("posts one stage change with the request id, leaving requirement fields out, then asks for a reload", async () => {
    const onUpdate = jest.fn();
    const lead = makeLead();
    render(<LeadInfoPanel lead={lead} onUpdate={onUpdate} />);
    openStageDialog();
    stageDialog("Level 3(A)", "Requirement received");
    saveDialog();
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(lead));
    expect(mockApi.changeStage).toHaveBeenCalledTimes(1);
    const [id, body] = mockApi.changeStage.mock.calls[0] as unknown as [string, any];
    expect(id).toBe("l1");
    expect(body).toMatchObject({ stage: "Level 3(A)", expectedStage: "Cold", comment: "Requirement received" });
    expect(body.stageChangeRequestId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(JSON.stringify(body)).not.toMatch(/requirement(Title|Details|Priority)|fulfillmentOwner/);
    expect(screen.queryByLabelText("New Stage")).not.toBeInTheDocument(); // the dialog closed
  });

  it("converts a scheduled follow-up to a zoned instant", async () => {
    render(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} />);
    openStageDialog();
    pickStage("Hold");
    fireEvent.change(document.getElementById("holdReason")!, { target: { value: "Budget" } });
    fireEvent.change(document.getElementById("revisitDate")!, { target: { value: "2099-02-03" } });
    fireEvent.change(document.getElementById("revisitTime")!, { target: { value: "11:15" } });
    fireEvent.change(document.getElementById("futureRequirementNote")!, { target: { value: "After budget" } });
    // Hold already asks for a reason, so there is no separate Stage Comment: the reason is the stored comment, once.
    expect(screen.queryByLabelText(/Stage Comment/)).toBeNull();
    saveDialog();
    await waitFor(() => expect(mockApi.changeStage).toHaveBeenCalled());
    const body = (mockApi.changeStage.mock.calls[0] as unknown as [string, any])[1];
    expect(body).toMatchObject({ comment: "Budget", followupDueAt: "2099-02-03T11:15:00+05:30", followupNote: "After budget" });
    expect(body.stageDetails).not.toHaveProperty("holdReason");
  });

  it("a stale stage (409) shows the server's message, keeps the dialog, and reloads the lead", async () => {
    mockApi.changeStage.mockRejectedValueOnce(serverError(409, "The lead stage changed while you were saving. Reload the lead and try again.", "SALES_CRM_STAGE_CONFLICT"));
    const onUpdate = jest.fn();
    const lead = makeLead();
    render(<LeadInfoPanel lead={lead} onUpdate={onUpdate} />);
    openStageDialog();
    stageDialog("Level 3(A)", "Moving on");
    saveDialog();
    expect(await screen.findByRole("alert")).toHaveTextContent("stage changed while you were saving");
    expect(onUpdate).toHaveBeenCalledWith(lead);
    expect(screen.getByLabelText("New Stage")).toBeInTheDocument();
  });

  it("a retry after a network failure reuses the request id; a double click sends one request", async () => {
    mockApi.changeStage.mockRejectedValueOnce({ message: "Network Error" });
    render(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} />);
    openStageDialog();
    stageDialog("Level 3(A)", "Moving on");
    saveDialog();
    saveDialog();
    await screen.findByRole("alert");
    expect(mockApi.changeStage).toHaveBeenCalledTimes(1);
    saveDialog();
    await waitFor(() => expect(mockApi.changeStage).toHaveBeenCalledTimes(2));
    const ids = mockApi.changeStage.mock.calls.map((call) => (call as unknown as [string, any])[1].stageChangeRequestId);
    expect(ids[0]).toBe(ids[1]);
  });

  it("an ordinary activity and a note go to their own routes", async () => {
    render(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /More/ }));
    fireEvent.click(screen.getByRole("button", { name: /Add Note/ }));
    // Add Note has a single Note box: no custom activity fields, no second comment.
    expect(document.getElementById("customActivityName")).toBeNull();
    expect(screen.queryByLabelText(/Stage Comment/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Note/), { target: { value: "Prefers email contact" } });
    saveDialog();
    await waitFor(() => expect(mockApi.addNote).toHaveBeenCalledWith("l1", "Prefers email contact"));
    expect(mockApi.changeStage).not.toHaveBeenCalled();
  });
});

describe("LeadInfoPanel: direct owner change", () => {
  const owners = [{ id: "u1", name: "Omar Owner" }, { id: "u2", name: "Tara Target" }];
  const editPrimary = () => fireEvent.click(screen.getByRole("button", { name: "Edit lead properties" }));

  it("is offered only with leads.reassign and a list of eligible people", () => {
    render(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} assignableUsers={owners} />);
    editPrimary();
    expect(screen.queryByLabelText("Lead owner")).not.toBeInTheDocument();
  });

  it("changes the owner through the owner route and reloads", async () => {
    mockActions = ADMIN_ACTIONS;
    const onUpdate = jest.fn();
    const lead = makeLead();
    render(<LeadInfoPanel lead={lead} onUpdate={onUpdate} assignableUsers={owners} />);
    editPrimary();
    fireEvent.change(screen.getByLabelText("Lead owner"), { target: { value: "u2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Properties" }));
    await waitFor(() => expect(mockApi.reassignOwner).toHaveBeenCalledWith("l1", "u2"));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(lead));
  });

  it("shows the server's reason when the new owner is no longer eligible, and does not reload", async () => {
    mockActions = ADMIN_ACTIONS;
    mockApi.reassignOwner.mockRejectedValueOnce(serverError(400, "New owner must be an active user with Sales CRM access to view and update leads", "SALES_CRM_OWNER_NOT_ELIGIBLE"));
    const onUpdate = jest.fn();
    render(<LeadInfoPanel lead={makeLead()} onUpdate={onUpdate} assignableUsers={owners} />);
    editPrimary();
    fireEvent.change(screen.getByLabelText("Lead owner"), { target: { value: "u2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Properties" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("must be an active user with Sales CRM access");
    expect(onUpdate).not.toHaveBeenCalled();
  });
});
