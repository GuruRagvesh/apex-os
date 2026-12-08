import { screen, fireEvent, waitFor } from "@testing-library/react";
import LeadInfoPanel from "../LeadInfoPanel";
import { STAGE_FORMS } from "../../../shared/types/stage-forms";
import { chooseOption } from "@apex/shared-ui/testing/select-helpers";
// The New Stage drop-down shows each stage's title and reports the stage itself.
const pickStage = (stage: string) => chooseOption(screen.getByLabelText("New Stage"), STAGE_FORMS[stage as keyof typeof STAGE_FORMS].title);
import { OWNER_ACTIONS, api, makeLead, renderWithQuery as render, serverError } from "../../__tests__/test-utils";

const mockApi = api();
let mockActions: string[] = OWNER_ACTIONS;
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmLeadsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  salesCrmRequirementsApi: { sourcingOwners: async () => [{ id: "u9", name: "Uma Sourcing", department: "Sourcing" }] },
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
const fillCapture = (stage: string, title: string) => {
  pickStage(stage);
  fireEvent.change(document.getElementById("requirementTitle")!, { target: { value: title } });
  fireEvent.change(document.getElementById("requirementDetails")!, { target: { value: "15 people" } });
  chooseOption(document.getElementById("requirementPriority")!, "High");
  fireEvent.change(screen.getByLabelText(/Stage Comment/), { target: { value: "Requirement received" } });
};
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save Activity" }));

describe("Lead stage change with requirement capture (activated)", () => {
  it("sends the stage, the requirement fields, the stale-stage guard and one request id in a single stage-change call", async () => {
    const onUpdate = jest.fn();
    const lead = makeLead();
    render(<LeadInfoPanel lead={lead} onUpdate={onUpdate} />);
    openStageDialog();
    fillCapture("Level 3(A)", " AWS training ");
    save();
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(lead));
    expect(mockApi.changeStage).toHaveBeenCalledTimes(1);
    const [id, body] = mockApi.changeStage.mock.calls[0] as unknown as [string, any];
    expect(id).toBe("l1");
    expect(body).toMatchObject({ stage: "Level 3(A)", expectedStage: "Cold", comment: "Requirement received" });
    expect(body.stageDetails).toEqual({ requirementTitle: "AWS training", requirementDetails: "15 people", requirementPriority: "High" });
    expect(body.stageChangeRequestId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(JSON.stringify(body)).not.toMatch(/fulfillmentOwner/); // none chosen: nothing is sent
  });

  it("a stale stage (409) shows the server's message, keeps the dialog and the typed requirement, and reloads the lead", async () => {
    mockApi.changeStage.mockRejectedValueOnce(serverError(409, "The lead stage changed while you were saving. Reload the lead and try again.", "SALES_CRM_STAGE_CONFLICT"));
    const onUpdate = jest.fn();
    const lead = makeLead();
    render(<LeadInfoPanel lead={lead} onUpdate={onUpdate} />);
    openStageDialog();
    fillCapture("Level 4(A)", "AWS training");
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("stage changed while you were saving");
    expect(onUpdate).toHaveBeenCalledWith(lead);
    expect(screen.getByLabelText("New Stage")).toBeInTheDocument();
    expect((document.getElementById("requirementTitle") as HTMLInputElement).value).toBe("AWS training");
  });

  it("a double click sends one request, and a retry after a network failure reuses the request id (one stage change, one requirement)", async () => {
    mockApi.changeStage.mockRejectedValueOnce({ message: "Network Error" });
    render(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} />);
    openStageDialog();
    fillCapture("Level 3(A)", "AWS training");
    save();
    save();
    await screen.findByRole("alert");
    expect(mockApi.changeStage).toHaveBeenCalledTimes(1);
    save();
    await waitFor(() => expect(mockApi.changeStage).toHaveBeenCalledTimes(2));
    const calls = mockApi.changeStage.mock.calls.map((call) => (call as unknown as [string, any])[1]);
    expect(calls[1].stageChangeRequestId).toBe(calls[0].stageChangeRequestId);
    expect(calls[1].stageDetails).toEqual(calls[0].stageDetails);
  });

  it("a refusal of the requirement (403 or 400) is shown in the dialog, which stays open for a correction", async () => {
    mockApi.changeStage.mockRejectedValueOnce(serverError(403, "Your Sales CRM access does not include creating requirements.", "SALES_CRM_ACTION_REQUIRED"));
    render(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} />);
    openStageDialog();
    fillCapture("Level 3(A)", "AWS training");
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("does not include creating requirements");
    expect(screen.getByLabelText("New Stage")).toBeInTheDocument();
  });

  it("a person without requirements.manage can still change the stage; no requirement is sent", async () => {
    mockActions = OWNER_ACTIONS.filter((action) => action !== "requirements.manage");
    const onUpdate = jest.fn();
    render(<LeadInfoPanel lead={makeLead()} onUpdate={onUpdate} />);
    openStageDialog();
    pickStage("Level 3(A)");
    fireEvent.change(screen.getByLabelText(/Stage Comment/), { target: { value: "Moving on" } });
    save();
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(JSON.stringify((mockApi.changeStage.mock.calls[0] as unknown as [string, any])[1])).not.toMatch(/requirement(Title|Details|Priority)/);
  });
});
