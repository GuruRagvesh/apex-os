import { fireEvent, screen, waitFor } from "@testing-library/react";
import LeadInfoPanel from "../LeadInfoPanel";
import { api, makeLead, renderWithQuery, REQUESTER_ACTIONS } from "../../__tests__/test-utils";
// The type-to-search picker (SearchableSelect) takes the same <option> children and onChange(e.target.value) as a native select;
// it is rendered as one here so these tests keep asserting the options, values and change behaviour they always did.
jest.mock("@apex/shared-ui", () => {
  const { createElement } = jest.requireActual("react");
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const SearchableSelect = ({ className, triggerClassName, searchPlaceholder, value, ...props }: Record<string, unknown>) => createElement("select", { ...props, value: value ?? "" });
  return { ...jest.requireActual("@apex/shared-ui"), SearchableSelect };
});

const mockApi = api();
let mockActions: string[] = REQUESTER_ACTIONS;

jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmLeadsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

const owners = [
  { id: "u1", name: "Omar Owner" },
  { id: "u2", name: "Tara Target" },
];

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = REQUESTER_ACTIONS;
});

describe("LeadInfoPanel direct ownership transfer", () => {
  it("immediately reassigns to the selected eligible owner without an approval request", async () => {
    const lead = makeLead();
    const onUpdate = jest.fn();
    renderWithQuery(<LeadInfoPanel lead={lead} onUpdate={onUpdate} assignableUsers={owners} />);

    fireEvent.doubleClick(document.querySelector('[class*="lead-profile-card"]')!);
    fireEvent.change(screen.getByLabelText("Lead owner"), { target: { value: "u2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Primary Details" }));

    await waitFor(() => expect(mockApi.reassignOwner).toHaveBeenCalledWith("l1", "u2"));
    expect(onUpdate).toHaveBeenCalledWith(lead);
    expect(screen.queryByText(/approval/i)).not.toBeInTheDocument();
  });

  it("does not expose the owner picker without leads.reassign", () => {
    mockActions = ["leads.view", "leads.update"];
    renderWithQuery(<LeadInfoPanel lead={makeLead()} onUpdate={jest.fn()} assignableUsers={owners} />);
    fireEvent.doubleClick(document.querySelector('[class*="lead-profile-card"]')!);
    expect(screen.queryByLabelText("Lead owner")).not.toBeInTheDocument();
  });

  it("does not expose the owner picker on a read-only former-owner record", () => {
    renderWithQuery(
      <LeadInfoPanel
        lead={makeLead({ access: { canViewContact: true, canEdit: false, isFormerOwner: true, isReadOnly: true } })}
        onUpdate={jest.fn()}
        assignableUsers={owners}
      />,
    );
    fireEvent.doubleClick(document.querySelector('[class*="lead-profile-card"]')!);
    expect(screen.queryByLabelText("Lead owner")).not.toBeInTheDocument();
  });
});
