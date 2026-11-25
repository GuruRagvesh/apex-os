import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import LeadDetail from "../LeadDetail";
import { ADMIN_ACTIONS, OWNER_ACTIONS, makeLead } from "../../__tests__/test-utils";

let mockActions: string[] = ADMIN_ACTIONS;
jest.mock("@apex/sales-crm-shared/api", () => ({
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("../LeadInfoPanel", () => ({ __esModule: true, default: ({ archiveControl }: { archiveControl?: React.ReactNode }) => <div data-testid="info-panel"><div>Lead Properties</div>{archiveControl}</div> }));
jest.mock("../LeadTabs", () => ({ __esModule: true, default: () => <div data-testid="tabs" /> }));

beforeEach(() => { mockActions = ADMIN_ACTIONS; });

describe("LeadDetail", () => {
  it("shows Archive Lead only to someone holding leads.delete (the server enforces it again)", () => {
    const { rerender } = render(<LeadDetail lead={makeLead()} onBack={jest.fn()} onUpdate={jest.fn()} onDelete={jest.fn()} />);
    expect(screen.getByRole("button", { name: "Archive Lead" })).toBeInTheDocument();
    mockActions = OWNER_ACTIONS;
    rerender(<LeadDetail lead={makeLead()} onBack={jest.fn()} onUpdate={jest.fn()} onDelete={jest.fn()} />);
    expect(screen.queryByRole("button", { name: "Archive Lead" })).not.toBeInTheDocument();
  });

  it("places Archive Lead inside the profile column after Lead Properties", () => {
    render(<LeadDetail lead={makeLead()} onBack={jest.fn()} onUpdate={jest.fn()} onDelete={jest.fn()} />);
    const properties = screen.getByText("Lead Properties");
    const archive = screen.getByRole("button", { name: "Archive Lead" });
    expect(screen.getByTestId("info-panel")).toContainElement(archive);
    expect(properties.compareDocumentPosition(archive) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("does not offer Archive when no handler is given", () => {
    render(<LeadDetail lead={makeLead()} onBack={jest.fn()} onUpdate={jest.fn()} />);
    expect(screen.queryByRole("button", { name: "Archive Lead" })).not.toBeInTheDocument();
  });

  it("asks first, and archives only after the confirmation", async () => {
    const onDelete = jest.fn(async () => undefined);
    render(<LeadDetail lead={makeLead()} onBack={jest.fn()} onUpdate={jest.fn()} onDelete={onDelete} />);
    fireEvent.click(screen.getByRole("button", { name: "Archive Lead" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Archive this lead?");
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Archive Lead" }));
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith("l1"));
  });

  it("shows why an archive attempt failed", () => {
    render(<LeadDetail lead={makeLead()} onBack={jest.fn()} onUpdate={jest.fn()} onDelete={jest.fn()} deleteError="Only admins can delete leads" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Only admins can delete leads");
  });

  it("renders the info panel and the tabs for the lead", () => {
    render(<LeadDetail lead={makeLead()} onBack={jest.fn()} onUpdate={jest.fn()} />);
    expect(screen.getByTestId("info-panel")).toBeInTheDocument();
    expect(screen.getByTestId("tabs")).toBeInTheDocument();
  });
});
