import { render, screen } from "@testing-library/react";
import SalesCrmPipelineRedirect from "../components/PipelineRedirect";

const replace = jest.fn();
let mockEntitlement: { hasWorkspaceAccess: boolean; actions: string[]; accessSource?: string } | null = null;
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
jest.mock("@apex/sales-crm-shared/api", () => ({
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: mockEntitlement }),
}));

const FULFILLED = "/sales-crm/requirements-sourcing?view=fulfilled";
beforeEach(() => replace.mockClear());

describe("/sales-crm/pipeline redirect (fulfilled requirements)", () => {
  it.each([["delivery.work"], ["requirements.manage"]])("goes to the fulfilled view for a person with %s, and shows no data of its own", (action) => {
    mockEntitlement = { hasWorkspaceAccess: true, actions: ["crm.workspace.open", action] };
    render(<SalesCrmPipelineRedirect />);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith(FULFILLED);
    expect(screen.getByRole("status")).toHaveTextContent("Opening fulfilled requirements");
  });

  it("a person who only has clients.view is not sent to the fulfilled view; they land on the first page they can open (the Dashboard)", () => {
    mockEntitlement = { hasWorkspaceAccess: true, actions: ["crm.workspace.open", "clients.view"] };
    render(<SalesCrmPipelineRedirect />);
    expect(replace).toHaveBeenCalledWith("/sales-crm/dashboard");
    expect(replace).not.toHaveBeenCalledWith(FULFILLED);
  });

  it("a sourcing-only person is not sent to the fulfilled view; they land on the first page they can open (the Dashboard)", () => {
    mockEntitlement = { hasWorkspaceAccess: true, actions: ["crm.workspace.open", "sourcing.work"] };
    render(<SalesCrmPipelineRedirect />);
    expect(replace).toHaveBeenCalledWith("/sales-crm/dashboard");
    expect(replace).not.toHaveBeenCalledWith(FULFILLED);
  });

  it("falls back to the first page the person can open when they have none of those actions", () => {
    mockEntitlement = { hasWorkspaceAccess: true, actions: ["crm.workspace.open", "trainers.view"] };
    render(<SalesCrmPipelineRedirect />);
    expect(replace).toHaveBeenCalledWith("/sales-crm/dashboard");
  });

  it("falls back to the Dashboard when nothing else opens (never to the fulfilled view)", () => {
    mockEntitlement = { hasWorkspaceAccess: true, actions: ["crm.workspace.open"] };
    render(<SalesCrmPipelineRedirect />);
    expect(replace).toHaveBeenCalledWith("/sales-crm/dashboard");
    expect(replace).not.toHaveBeenCalledWith(FULFILLED);
  });

  it("without workspace access it never targets the fulfilled view, even with the actions", () => {
    mockEntitlement = { hasWorkspaceAccess: false, actions: ["requirements.manage", "delivery.work", "clients.view"] };
    render(<SalesCrmPipelineRedirect />);
    expect(replace).not.toHaveBeenCalledWith(FULFILLED);
    expect(replace).not.toHaveBeenCalledWith("/sales-crm/clients");
  });

  it("while the entitlement has not loaded it does not target the fulfilled view", () => {
    mockEntitlement = null;
    render(<SalesCrmPipelineRedirect />);
    expect(replace).not.toHaveBeenCalledWith(FULFILLED);
  });
});
