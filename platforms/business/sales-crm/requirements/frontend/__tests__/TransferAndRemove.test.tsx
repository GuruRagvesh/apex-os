import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import RequirementDetail from "../screens/RequirementDetail";
import { MANAGER_ACTIONS, SOURCER_ACTIONS, VIEWER_ACTIONS, makeDetail, renderWithQuery, requirementsApi, serverError } from "./test-utils";

const mockApi: any = { ...requirementsApi(), transfer: jest.fn(), deleteStoredFile: jest.fn(), downloadDocument: jest.fn() };
let mockActions: string[] = MANAGER_ACTIONS;
let mockUserId = "u1";
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmRequirementsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  salesCrmClientsApi: { options: jest.fn(async () => []), contacts: jest.fn(async () => []) },
  salesCrmTrainersApi: { options: jest.fn(async () => []) },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: mockUserId, name: `User ${mockUserId}`, role: "EMPLOYEE" } }),
}));
jest.mock("@apex/shared-utilities/use-debounce", () => ({ useDebounce: (value: unknown) => value }));

const STORED = { id: "d9", category: "CLIENT_PO", status: "UPLOADED", version: 1, createdAt: "2026-11-05T10:00:00.000Z", fileName: "po.pdf", mimeType: "application/pdf", sizeBytes: 2048, storageKind: "STORED_FILE", url: null, canDownload: true } as any;
const LINK = { id: "d1", category: "OTHER", status: "UPLOADED", version: 1, createdAt: "2026-11-05T10:00:00.000Z", fileName: "spec-link", mimeType: "text/uri-list", sizeBytes: 0, storageKind: "EXTERNAL_LINK", url: "https://files.test/spec", canDownload: false } as any;

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = MANAGER_ACTIONS;
  mockUserId = "u1";
  mockApi.get.mockResolvedValue(makeDetail());
  mockApi.matches.mockResolvedValue([]);
});

const openTransfer = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole("button", { name: "Transfer to fulfilment" }));
  return screen.getByRole("dialog", { name: "Transfer to fulfilment" });
};

describe("Transfer to fulfilment: the server decides readiness", () => {
  it("is offered to a person who may source, while the requirement is still in sourcing", async () => {
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    expect(await screen.findByRole("button", { name: "Transfer to fulfilment" })).toBeInTheDocument();
  });

  it.each([
    ["it is already transferred", { transferredAt: "2026-11-06T10:00:00.000Z" }],
    ["it is a direct requirement", { origin: "DIRECT_PIPELINE" }],
    ["the server says the person cannot source it", { access: { canEdit: true, canMutateBudget: true, canContribute: true, canSource: false, canDeliver: false } }],
  ])("is not offered when %s", async (_label, over) => {
    mockApi.get.mockResolvedValue(makeDetail(over as any));
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 });
    expect(screen.queryByRole("button", { name: "Transfer to fulfilment" })).not.toBeInTheDocument();
  });

  it("is not offered without sourcing.work, whatever the server's access flags say", async () => {
    mockActions = VIEWER_ACTIONS;
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 });
    expect(screen.queryByRole("button", { name: "Transfer to fulfilment" })).not.toBeInTheDocument();
  });

  it("sends one transfer with a key, disables the button while it runs, and ignores a double click", async () => {
    const user = userEvent.setup();
    let finish: (value: unknown) => void = () => undefined;
    mockApi.transfer.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    const dialog = await openTransfer(user);
    await user.click(within(dialog).getByRole("button", { name: "Transfer" }));
    expect(within(dialog).getByRole("button", { name: "Transferring…" })).toBeDisabled();
    await user.click(within(dialog).getByRole("button", { name: "Transferring…" }));
    expect(mockApi.transfer).toHaveBeenCalledTimes(1);
    expect(mockApi.transfer.mock.calls[0][0]).toBe("r1");
    expect(mockApi.transfer.mock.calls[0][1]).toMatch(/^transfer-req-[0-9a-f-]{36}$/);
    mockApi.get.mockResolvedValue(makeDetail({ transferredAt: "2026-11-06T10:00:00.000Z", status: "Fulfillment" }));
    await act(async () => finish(makeDetail({ transferredAt: "2026-11-06T10:00:00.000Z" })));
    expect(await screen.findByText("Requirement transferred to fulfilment.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Transfer to fulfilment" })).not.toBeInTheDocument());
  });

  it("a not-ready 409 shows the server's ordered missing list, keeps the dialog, and a retry reuses the same key", async () => {
    const user = userEvent.setup();
    mockApi.transfer
      .mockRejectedValueOnce(serverError(409, "The requirement is not ready to transfer.", { code: "SALES_CRM_TRANSFER_NOT_READY", missing: ["APPROVED_TRAINER", "CLIENT_PO", "TRAINER_PO"] }))
      .mockResolvedValue(makeDetail());
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    const dialog = await openTransfer(user);
    await user.click(within(dialog).getByRole("button", { name: "Transfer" }));
    expect(await within(dialog).findByText("This requirement is not ready to transfer yet.")).toBeInTheDocument();
    const list = within(dialog).getByRole("list", { name: "Still missing" });
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["An approved trainer", "A client purchase order", "A trainer purchase order"]);
    await user.click(within(dialog).getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(mockApi.transfer).toHaveBeenCalledTimes(2));
    expect(mockApi.transfer.mock.calls[1][1]).toBe(mockApi.transfer.mock.calls[0][1]);
  });

  it("other conflicts and failures show the server's message without a missing list; the browser never works out readiness itself", async () => {
    const user = userEvent.setup();
    mockApi.get.mockResolvedValue(makeDetail({ trainers: [], documents: [], client: null, poc: null }));
    mockApi.transfer.mockRejectedValueOnce(serverError(409, "This requirement has already been transferred to fulfilment.", { code: "SALES_CRM_REQUIREMENT_STATUS_CONFLICT" }));
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    const dialog = await openTransfer(user); // offered even though the page shows nothing ready: the server decides
    await user.click(within(dialog).getByRole("button", { name: "Transfer" }));
    expect(await within(dialog).findByText("This requirement has already been transferred to fulfilment.")).toBeInTheDocument();
    expect(within(dialog).queryByRole("list", { name: "Still missing" })).not.toBeInTheDocument();
  });

  it("an exact replay (the server returns the first result) closes the dialog like a first success", async () => {
    const user = userEvent.setup();
    mockApi.transfer.mockResolvedValue(makeDetail({ transferredAt: "2026-11-06T10:00:00.000Z" }));
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    const dialog = await openTransfer(user);
    await user.click(within(dialog).getByRole("button", { name: "Transfer" }));
    expect(await screen.findByText("Requirement transferred to fulfilment.")).toBeInTheDocument();
  });

  it("losing sourcing.work while the dialog is open closes it", async () => {
    const user = userEvent.setup();
    const { rerenderWithQuery } = renderWithQuery(<RequirementDetail requirementId="r1" />);
    await openTransfer(user);
    mockActions = ["crm.workspace.open", "requirements.manage"];
    rerenderWithQuery(<RequirementDetail requirementId="r1" />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Transfer to fulfilment" })).not.toBeInTheDocument();
  });

  it("a dialog traps focus, stays open on Escape, closes with ×, and returns focus to the button that opened it", async () => {
    const user = userEvent.setup();
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    const opener = await screen.findByRole("button", { name: "Transfer to fulfilment" });
    await user.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Transfer to fulfilment" });
    for (let i = 0; i < 6; i += 1) { await user.tab(); expect(dialog).toContainElement(document.activeElement as HTMLElement); }
    // A form dialog keeps what was typed: Escape does nothing, only × or Cancel close it.
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it("an account switch drops the open dialog", async () => {
    const user = userEvent.setup();
    const { rerenderWithQuery } = renderWithQuery(<RequirementDetail requirementId="r1" />);
    await openTransfer(user);
    mockUserId = "u2";
    rerenderWithQuery(<RequirementDetail requirementId="r1" />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 });
    expect(mockApi.transfer).not.toHaveBeenCalled();
  });
});

describe("Removing documents", () => {
  it("a stored file is removed through its own route, after asking", async () => {
    const user = userEvent.setup();
    mockApi.get.mockResolvedValue(makeDetail({ documents: [STORED, LINK] }));
    mockApi.deleteStoredFile.mockResolvedValue({ id: "d9", removed: true });
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await user.click(await screen.findByRole("button", { name: "Remove po.pdf" }));
    const dialog = screen.getByRole("dialog", { name: "Remove file" });
    expect(within(dialog).getByText(/deleted and cannot be recovered/)).toBeInTheDocument();
    expect(mockApi.deleteStoredFile).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Remove file" }));
    await waitFor(() => expect(mockApi.deleteStoredFile).toHaveBeenCalledWith("r1", "d9"));
    expect(mockApi.deleteDocument).not.toHaveBeenCalled();
    expect(await screen.findByText("Document removed.")).toBeInTheDocument();
  });

  it("a link goes through the link route and the dialog says nothing outside is touched", async () => {
    const user = userEvent.setup();
    mockApi.get.mockResolvedValue(makeDetail({ documents: [STORED, LINK] }));
    mockApi.deleteDocument.mockResolvedValue({ id: "d1", removed: true });
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await user.click(await screen.findByRole("button", { name: "Remove spec-link" }));
    const dialog = screen.getByRole("dialog", { name: "Remove link" });
    expect(within(dialog).getByText(/is not touched/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Remove link" }));
    await waitFor(() => expect(mockApi.deleteDocument).toHaveBeenCalledWith("r1", "d1"));
    expect(mockApi.deleteStoredFile).not.toHaveBeenCalled();
  });

  it("a failure is shown and the dialog stays; a document that is already gone (404) counts as removed", async () => {
    const user = userEvent.setup();
    mockApi.get.mockResolvedValue(makeDetail({ documents: [STORED] }));
    mockApi.deleteStoredFile.mockRejectedValueOnce(serverError(503, "File storage is not available right now. Try again later.", { code: "SALES_CRM_STORAGE_UNAVAILABLE" })).mockRejectedValueOnce(serverError(404, "Document not found"));
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await user.click(await screen.findByRole("button", { name: "Remove po.pdf" }));
    const dialog = screen.getByRole("dialog", { name: "Remove file" });
    await user.click(within(dialog).getByRole("button", { name: "Remove file" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The server had a problem");
    await user.click(within(dialog).getByRole("button", { name: "Remove file" }));
    expect(await screen.findByText("Document removed.")).toBeInTheDocument();
  });

  it("Remove is offered only to a person who may source", async () => {
    mockActions = ["crm.workspace.open", "requirements.manage"];
    mockApi.get.mockResolvedValue(makeDetail({ documents: [STORED, LINK] }));
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 });
    expect(screen.queryByRole("button", { name: /^Remove / })).not.toBeInTheDocument();
  });

  it("losing sourcing.work with the removal dialog open closes it", async () => {
    const user = userEvent.setup();
    mockApi.get.mockResolvedValue(makeDetail({ documents: [STORED] }));
    const { rerenderWithQuery } = renderWithQuery(<RequirementDetail requirementId="r1" />);
    await user.click(await screen.findByRole("button", { name: "Remove po.pdf" }));
    mockActions = ["crm.workspace.open", "requirements.manage"];
    rerenderWithQuery(<RequirementDetail requirementId="r1" />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("Redaction stays server-driven on the activated page", () => {
  it("hidden budgets, trainer budget and rates use protected masks and never appear as numbers", async () => {
    mockActions = SOURCER_ACTIONS;
    mockApi.get.mockResolvedValue(makeDetail({
      requirementBudget: null, trainerBudget: null, commercialValue: null, costPerUnit: null,
      trainers: [{ id: "m1", trainerId: "t1", status: "REVIEWING", rejectionReason: null, reviewedAt: null, proposedRate: null, approvedRate: null, trainer: { id: "t1", firstName: "Ravi", lastName: "Kumar", technologies: [], availability: "AVAILABLE" } }],
    }));
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 });
    expect(screen.getAllByRole("img", { name: "Protected information" }).length).toBeGreaterThanOrEqual(3);
    expect(document.body.textContent).not.toMatch(/₹\s?[0-9]/);
  });
});
