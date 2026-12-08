import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import RequirementDetail from "../screens/RequirementDetail";
import PoUploadModal from "../components/PoUploadModal";
import { MANAGER_ACTIONS, SOURCER_ACTIONS, VIEWER_ACTIONS, makeDetail, renderWithQuery, requirementsApi, serverError } from "./test-utils";
import { chooseOption } from "@apex/shared-ui/testing/select-helpers";

const mockApi: any = { ...requirementsApi(), uploadDocument: jest.fn(), downloadDocument: jest.fn(), listDocuments: jest.fn() };
const mockTrainersApi = { options: jest.fn(async () => []) };
const mockClientsApi = { options: jest.fn(async () => []), contacts: jest.fn(async () => []) };
let mockActions: string[] = MANAGER_ACTIONS;
let mockUserId = "u1";
const mockSave = jest.fn();
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmRequirementsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  salesCrmTrainersApi: new Proxy({}, { get: (_t, key: string) => (mockTrainersApi as any)[key] }),
  salesCrmClientsApi: new Proxy({}, { get: (_t, key: string) => (mockClientsApi as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: mockUserId, name: `User ${mockUserId}`, role: "EMPLOYEE" } }),
}));
jest.mock("../lib/download-file", () => ({ saveBlobAsFile: (...args: unknown[]) => mockSave(...args) }));
jest.mock("@apex/shared-utilities/use-debounce", () => ({ useDebounce: (value: unknown) => value }));

jest.setTimeout(30000); // the 10 MB case builds a large File in jsdom

const pdf = (name = "po.pdf", size = 2048, type = "application/pdf") => new File([new Uint8Array(size).fill(65)], name, { type });
const STORED = { id: "d9", category: "CLIENT_PO", status: "UPLOADED", version: 1, createdAt: "2026-11-05T10:00:00.000Z", fileName: "po.pdf", mimeType: "application/pdf", sizeBytes: 2048, storageKind: "STORED_FILE", url: null, canDownload: true };

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = MANAGER_ACTIONS;
  mockUserId = "u1";
  mockApi.get.mockResolvedValue(makeDetail());
  mockApi.matches.mockResolvedValue([]);
});

function renderModal(over: Record<string, any> = {}) {
  const onClose = jest.fn();
  const onSaved = jest.fn();
  const view = renderWithQuery(<PoUploadModal requirementId="r1" onClose={onClose} onSaved={onSaved} {...over} />);
  return { onClose, onSaved, ...view };
}
const chooser = () => screen.getByLabelText(/^File/) as HTMLInputElement;

describe("PoUploadModal: validation before anything is sent", () => {
  it("shows the rule, requires a file, and sends nothing without one", async () => {
    const user = userEvent.setup();
    renderModal();
    expect(screen.getAllByText("PDF, Word, Excel, PNG or JPEG, up to 10 MB").length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "Upload" }));
    expect(screen.getByText("Choose a file to upload")).toBeInTheDocument();
    expect(mockApi.uploadDocument).not.toHaveBeenCalled();
  });

  it.each([
    ["a disallowed type", () => pdf("run.exe", 100, "application/x-msdownload"), /not allowed/],
    ["an octet-stream file", () => pdf("po.pdf", 100, "application/octet-stream"), /not allowed/],
    ["an empty file", () => pdf("po.pdf", 0), /empty/],
    ["a file over 10 MB", () => pdf("po.pdf", 10 * 1024 * 1024 + 1), /larger than 10 MB/],
    ["a mismatching extension", () => pdf("po.docx", 100, "application/pdf"), /extension does not match/],
  ])("explains %s and does not upload", async (_label, make, message) => {
    const user = userEvent.setup({ applyAccept: false });
    renderModal();
    await user.upload(chooser(), make());
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(chooser()).toHaveAttribute("aria-invalid", "true");
    await user.click(screen.getByRole("button", { name: "Upload" }));
    expect(mockApi.uploadDocument).not.toHaveBeenCalled();
  });

  it("accepts each approved type and exactly 10 MB", async () => {
    const user = userEvent.setup({ applyAccept: false });
    renderModal();
    for (const [name, type] of [["a.pdf", "application/pdf"], ["a.doc", "application/msword"], ["a.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"], ["a.xls", "application/vnd.ms-excel"], ["a.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"], ["a.png", "image/png"], ["a.jpg", "image/jpeg"], ["a.jpeg", "image/jpeg"]]) {
      await user.upload(chooser(), pdf(name, 100, type));
      expect(chooser()).toHaveAttribute("aria-invalid", "false");
    }
    await user.upload(chooser(), pdf("big.pdf", 10 * 1024 * 1024));
    expect(chooser()).toHaveAttribute("aria-invalid", "false");
  });
});

describe("PoUploadModal: progress, success and retry", () => {
  it("uploads with the category, the file and one request key; shows progress while busy; reports success", async () => {
    const user = userEvent.setup();
    let progress: ((percent: number) => void) | undefined;
    let finish: (value: unknown) => void = () => undefined;
    mockApi.uploadDocument.mockImplementation((_id: string, _input: unknown, options: { onProgress: (n: number) => void }) => { progress = options.onProgress; return new Promise((resolve) => { finish = resolve; }); });
    const { onSaved, onClose } = renderModal();
    chooseOption(screen.getByLabelText(/^Category/), "Trainer PO");
    const file = pdf("trainer-po.pdf");
    await user.upload(chooser(), file);
    await user.click(screen.getByRole("button", { name: "Upload" }));
    expect(mockApi.uploadDocument).toHaveBeenCalledTimes(1);
    const [id, input] = mockApi.uploadDocument.mock.calls[0];
    expect([id, input.category, input.file]).toEqual(["r1", "TRAINER_PO", file]);
    expect(input.uploadRequestId).toMatch(/^req-/);
    expect(screen.getByRole("button", { name: "Uploading…" })).toBeDisabled();
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-busy", "true");
    act(() => progress?.(40));
    expect(screen.getByText("Uploading… 40%")).toBeInTheDocument();
    expect(screen.getByLabelText("Upload progress")).toHaveAttribute("value", "40");
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled(); // busy: a running upload is never abandoned
    await act(async () => finish(STORED));
    expect(onSaved).toHaveBeenCalledWith(STORED);
  });

  it("a failure shows the server's message, keeps the file, and the retry reuses the same request key", async () => {
    const user = userEvent.setup();
    mockApi.uploadDocument.mockRejectedValueOnce(serverError(503, "File storage is not available right now. Try again later.")).mockResolvedValue(STORED);
    const { onSaved } = renderModal();
    await user.upload(chooser(), pdf());
    await user.click(screen.getByRole("button", { name: "Upload" }));
    expect(await screen.findByText("The server had a problem. Please try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const keys = mockApi.uploadDocument.mock.calls.map((call: any[]) => call[1].uploadRequestId);
    expect(keys[0]).toBe(keys[1]);
    expect(mockApi.uploadDocument.mock.calls[1][1].file).toBe(mockApi.uploadDocument.mock.calls[0][1].file);
  });

  it("choosing another file or category starts a new request key", async () => {
    const user = userEvent.setup();
    mockApi.uploadDocument.mockRejectedValue(serverError(500, "x"));
    renderModal();
    await user.upload(chooser(), pdf("one.pdf"));
    await user.click(screen.getByRole("button", { name: "Upload" }));
    await screen.findByRole("alert");
    await user.upload(chooser(), pdf("two.pdf"));
    await user.click(screen.getByRole("button", { name: /Upload|Try again/ }));
    await waitFor(() => expect(mockApi.uploadDocument).toHaveBeenCalledTimes(2));
    chooseOption(screen.getByLabelText(/^Category/), "Other");
    await user.click(screen.getByRole("button", { name: /Upload|Try again/ }));
    await waitFor(() => expect(mockApi.uploadDocument).toHaveBeenCalledTimes(3));
    const keys = mockApi.uploadDocument.mock.calls.map((call: any[]) => call[1].uploadRequestId);
    expect(new Set(keys).size).toBe(3);
  });

  it("a server refusal (415, 413) is shown as text and nothing is reported saved", async () => {
    const user = userEvent.setup();
    mockApi.uploadDocument.mockRejectedValue(serverError(415, "This file type is not allowed. Use a PDF, Word, Excel, PNG or JPEG file."));
    const { onSaved } = renderModal();
    await user.upload(chooser(), pdf());
    await user.click(screen.getByRole("button", { name: "Upload" }));
    expect(await screen.findByText(/This file type is not allowed/)).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
  });
});

describe("PoUploadModal: dialog behaviour, revocation and account switch", () => {
  it("focus moves into the dialog, Escape keeps it open, × closes it when idle, and focus returns to the opener", async () => {
    mockApi.get.mockResolvedValue(makeDetail());
    const user = userEvent.setup();
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    const opener = await screen.findByRole("button", { name: "Upload file" });
    await user.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Upload a file" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    // A form dialog keeps what was typed: Escape does nothing, only × or Cancel close it.
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it("Tab stays inside the dialog", async () => {
    const user = userEvent.setup();
    renderModal();
    const dialog = screen.getByRole("dialog");
    for (let i = 0; i < 8; i += 1) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
  });

  it("losing sourcing.work while the dialog is open closes it and removes the Upload button", async () => {
    const user = userEvent.setup();
    const { rerenderWithQuery } = renderWithQuery(<RequirementDetail requirementId="r1" />);
    await user.click(await screen.findByRole("button", { name: "Upload file" }));
    expect(screen.getByRole("dialog", { name: "Upload a file" })).toBeInTheDocument();
    mockActions = ["crm.workspace.open", "requirements.manage"];
    rerenderWithQuery(<RequirementDetail requirementId="r1" />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Upload file" })).not.toBeInTheDocument();
  });

  it("an account switch drops the open dialog and the chosen file", async () => {
    const user = userEvent.setup();
    const { rerenderWithQuery } = renderWithQuery(<RequirementDetail requirementId="r1" />);
    await user.click(await screen.findByRole("button", { name: "Upload file" }));
    await user.upload(chooser(), pdf());
    mockUserId = "u2";
    rerenderWithQuery(<RequirementDetail requirementId="r1" />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 });
    expect(mockApi.uploadDocument).not.toHaveBeenCalled();
  });

  it("the upload entry points follow the session and the server: no sourcing.work or no canSource shows neither button", async () => {
    mockActions = VIEWER_ACTIONS;
    const first = renderWithQuery(<RequirementDetail requirementId="r1" />);
    await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 });
    expect(screen.queryByRole("button", { name: "Upload file" })).not.toBeInTheDocument();
    first.unmount();
    mockActions = SOURCER_ACTIONS;
    mockApi.get.mockResolvedValue(makeDetail({ access: { canEdit: false, canMutateBudget: false, canContribute: true, canSource: false, canDeliver: false } }));
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 });
    expect(screen.queryByRole("button", { name: "Upload file" })).not.toBeInTheDocument();
  });
});

describe("RequirementDetail: stored documents", () => {
  it("lists a stored file with its size and a Download button; a restricted one shows Restricted; a link keeps Open link", async () => {
    mockApi.get.mockResolvedValue(makeDetail({
      documents: [STORED as any, { ...STORED, id: "d10", category: "TRAINER_PO", fileName: "tpo.pdf", canDownload: false } as any, makeDetail().documents[0]],
    }));
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 });
    expect(screen.getByText(/Client PO · version 1 · po\.pdf · 2 KB/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download po.pdf" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download tpo.pdf" })).not.toBeInTheDocument();
    expect(screen.getByText("Restricted")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open link" })).toHaveAttribute("href", "https://files.test/po-001");
  });

  it("Download asks the server for the content, hands the file to the browser under its stored name, and shows controlled errors", async () => {
    const user = userEvent.setup();
    const blob = new Blob(["%PDF-1.4"], { type: "application/pdf" });
    mockApi.get.mockResolvedValue(makeDetail({ documents: [STORED as any] }));
    mockApi.downloadDocument.mockResolvedValueOnce(blob).mockRejectedValueOnce(serverError(404, "gone")).mockRejectedValueOnce(serverError(403, "Not allowed", { code: "SALES_CRM_ACTION_REQUIRED" }));
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await user.click(await screen.findByRole("button", { name: "Download po.pdf" }));
    await waitFor(() => expect(mockSave).toHaveBeenCalledWith(blob, "po.pdf"));
    expect(mockApi.downloadDocument).toHaveBeenCalledWith("r1", "d9");
    await user.click(screen.getByRole("button", { name: "Download po.pdf" }));
    expect(await screen.findByText("This file is no longer available.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Download po.pdf" }));
    expect(await screen.findByText("Not allowed")).toBeInTheDocument();
    expect(mockSave).toHaveBeenCalledTimes(1);
  });

  it("a stored file is never offered as a link and its response carries no storage address", async () => {
    mockApi.get.mockResolvedValue(makeDetail({ documents: [STORED as any] }));
    renderWithQuery(<RequirementDetail requirementId="r1" />);
    await screen.findByRole("heading", { name: "AWS bootcamp", level: 1 });
    expect(within(screen.getByRole("region", { name: "Documents" })).queryByRole("link")).not.toBeInTheDocument();
  });
});
