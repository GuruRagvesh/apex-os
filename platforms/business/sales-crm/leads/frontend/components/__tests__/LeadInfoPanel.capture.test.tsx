import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import LeadInfoPanel from "../LeadInfoPanel";
import { STAGE_FORMS } from "../../../shared/types/stage-forms";
import { chooseOption } from "../../__tests__/select-helpers";
// The New Stage drop-down shows each stage's title and reports the stage itself.
const pickStage = (stage: string) => chooseOption(screen.getByLabelText("New Stage"), STAGE_FORMS[stage as keyof typeof STAGE_FORMS].title);
import { OWNER_ACTIONS, api, makeLead, renderWithQuery as render, serverError } from "../../__tests__/test-utils";

const mockApi = api();
let mockActions: string[] = OWNER_ACTIONS;
const mockContacts = jest.fn(async (..._args: unknown[]) => [{ id: "k1", firstName: "Asha", lastName: "Rao", isPrimary: true }]);
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmLeadsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  salesCrmRequirementsApi: { sourcingOwners: async () => [{ id: "u9", name: "Uma Sourcing", department: "Sourcing" }] },
  salesCrmClientsApi: { options: async () => [], contacts: (...args: unknown[]) => mockContacts(...args) },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "Omar Owner", role: "EMPLOYEE" } }),
}));
jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

beforeEach(() => { jest.clearAllMocks(); mockActions = OWNER_ACTIONS; mockContacts.mockResolvedValue([{ id: "k1", firstName: "Asha", lastName: "Rao", isPrimary: true }]); });

const openStageDialog = () => {
  fireEvent.click(screen.getByRole("button", { name: /More/ }));
  fireEvent.click(screen.getByRole("button", { name: /Change Stage/ }));
};
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save Activity" }));

describe.each(["Level 3(A)", "Level 4(A)", "Level 6"])("%s: Add Requirement (owner 2026-12-17)", (stage) => {
  const add = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const card = (n: number) => within(screen.getByRole("region", { name: `Requirement ${n}` }));
  const type = (n: number, label: string | RegExp, value: string) => fireEvent.change(card(n).getByLabelText(label), { target: { value } });
  const fill = (n: number, title: string) => {
    type(n, "Title (required)", title);
    type(n, "Training category (required)", "Cloud");
    type(n, /^Technologies/, "AWS, Azure");
    type(n, "Delivery mode (required)", "Online");
  };
  const open = (over = {}) => {
    const onUpdate = jest.fn();
    render(<LeadInfoPanel lead={makeLead({ companyId: "c1", ...over })} onUpdate={onUpdate} />);
    openStageDialog();
    pickStage(stage);
    return onUpdate;
  };
  const sent = () => (mockApi.changeStage.mock.calls[0] as unknown as [string, any])[1];

  it("opens with the button only: no fields, no Stage Comment", () => {
    open();
    expect(screen.getByRole("button", { name: "Add Requirement" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Stage Comment/)).toBeNull();
    expect(screen.queryByRole("region", { name: /^Requirement/ })).toBeNull();
    expect(document.getElementById("requirementTitle")).toBeNull();
  });

  it("sends every requirement with the stage in one call", async () => {
    const onUpdate = open();
    add("Add Requirement");
    fill(1, "AWS training");
    add("Add Another Requirement");
    fill(2, "Azure training");
    await waitFor(() => expect(mockContacts).toHaveBeenCalled());
    await card(2).findByText("Asha Rao");
    save();
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(mockApi.changeStage).toHaveBeenCalledTimes(1);
    expect(mockApi.addRequirement).not.toHaveBeenCalled();
    expect(sent()).toMatchObject({ stage, expectedStage: "Cold", comment: "2 requirements added: AWS training, Azure training" });
    expect(sent().requirements).toEqual(["AWS training", "Azure training"].map((title) => expect.objectContaining({ title, category: "Cloud", technologies: ["AWS", "Azure"], deliveryMode: "Online", priority: "Medium", clientId: "c1", pocId: "k1" })));
  });

  it("an incomplete requirement stops the save and shows what is missing; removing it lets the rest through", async () => {
    const onUpdate = open();
    add("Add Requirement");
    fill(1, "AWS training");
    add("Add Another Requirement");
    save();
    expect(card(2).getByText("Give the requirement a title")).toBeInTheDocument();
    expect(mockApi.changeStage).not.toHaveBeenCalled();
    add("Remove requirement 2");
    save();
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(sent().requirements).toHaveLength(1);
  });

  it("a client without contacts does not block the requirement", async () => {
    mockContacts.mockResolvedValue([]);
    const onUpdate = open();
    add("Add Requirement");
    fill(1, "AWS training");
    save();
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(sent().requirements[0].pocId).toBeUndefined();
  });

  it("the stage can change without a requirement, also for a person who may not create one", async () => {
    mockActions = OWNER_ACTIONS.filter((action) => action !== "requirements.manage");
    const onUpdate = open();
    expect(screen.queryByRole("button", { name: "Add Requirement" })).toBeNull();
    expect(screen.getByRole("note")).toHaveTextContent("does not include creating requirements");
    save();
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(sent()).not.toHaveProperty("requirements");
    expect(sent().comment).toContain(`Stage changed to ${stage}`);
  });

  it("a double click sends one request; a failure keeps the typed requirement, and a retry reuses the request id", async () => {
    mockApi.changeStage.mockRejectedValueOnce({ message: "Network Error" });
    open();
    add("Add Requirement");
    fill(1, "AWS training");
    await card(1).findByText("Asha Rao"); // the contact is part of what is sent
    save();
    save();
    await screen.findByRole("alert");
    expect(mockApi.changeStage).toHaveBeenCalledTimes(1);
    expect((card(1).getByLabelText("Title (required)") as HTMLInputElement).value).toBe("AWS training");
    save();
    await waitFor(() => expect(mockApi.changeStage).toHaveBeenCalledTimes(2));
    const calls = mockApi.changeStage.mock.calls.map((call) => (call as unknown as [string, any])[1]);
    expect(calls[1].stageChangeRequestId).toBe(calls[0].stageChangeRequestId);
    expect(calls[1].requirements).toEqual(calls[0].requirements);
  });

  it("a stale stage (409) shows the server's message, keeps the dialog and reloads the lead", async () => {
    mockApi.changeStage.mockRejectedValueOnce(serverError(409, "The lead stage changed while you were saving. Reload the lead and try again.", "SALES_CRM_STAGE_CONFLICT"));
    const onUpdate = open();
    add("Add Requirement");
    fill(1, "AWS training");
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("stage changed while you were saving");
    expect(onUpdate).toHaveBeenCalled();
    expect(card(1).getByLabelText("Title (required)")).toBeInTheDocument();
  });
});
