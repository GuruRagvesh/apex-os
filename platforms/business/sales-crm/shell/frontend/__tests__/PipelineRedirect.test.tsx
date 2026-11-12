import { render, screen } from "@testing-library/react";
import SalesCrmPipelineRedirect from "../components/PipelineRedirect";

const replace = jest.fn();
let mockEntitlement: { hasWorkspaceAccess: boolean; actions: string[]; accessSource?: string } | null = null;
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
jest.mock("@apex/sales-crm-shared/api", () => ({
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: mockEntitlement }),
}));

beforeEach(() => replace.mockClear());

describe("/sales-crm/pipeline redirect", () => {
  it("goes to Clients for a person who may open it", () => {
    mockEntitlement = { hasWorkspaceAccess: true, actions: ["crm.workspace.open", "clients.view"] };
    render(<SalesCrmPipelineRedirect />);
    expect(replace).toHaveBeenCalledWith("/sales-crm/clients");
    expect(screen.getByRole("status")).toHaveTextContent("Opening the client directory");
  });

  it("falls back to the first page the person can open when they may not open Clients", () => {
    mockEntitlement = { hasWorkspaceAccess: true, actions: ["crm.workspace.open", "trainers.view"] };
    render(<SalesCrmPipelineRedirect />);
    expect(replace).toHaveBeenCalledWith("/sales-crm/trainers");
  });

  it("falls back to the Dashboard when nothing else opens (and never loops back to Clients)", () => {
    mockEntitlement = { hasWorkspaceAccess: true, actions: ["crm.workspace.open"] };
    render(<SalesCrmPipelineRedirect />);
    expect(replace).toHaveBeenCalledWith("/sales-crm/dashboard");
    expect(replace).not.toHaveBeenCalledWith("/sales-crm/clients");
  });

  it("without workspace access it does not send anyone to Clients", () => {
    mockEntitlement = { hasWorkspaceAccess: false, actions: ["clients.view"] };
    render(<SalesCrmPipelineRedirect />);
    expect(replace).not.toHaveBeenCalledWith("/sales-crm/clients");
  });
});
