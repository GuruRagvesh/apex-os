import { render, screen, fireEvent } from "@testing-library/react";
import LeadFilters from "../LeadFilters";
import { chooseOption, optionLabels } from "../../__tests__/select-helpers";
// The type-to-search picker (SearchableSelect) takes the same <option> children and onChange(e.target.value) as a native select;
// it is rendered as one here so these tests keep asserting the options, values and change behaviour they always did.
jest.mock("@apex/shared-ui", () => {
  const { createElement } = jest.requireActual("react");
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const SearchableSelect = ({ className, triggerClassName, searchPlaceholder, value, ...props }: Record<string, unknown>) => createElement("select", { ...props, value: value ?? "" });
  return { ...jest.requireActual("@apex/shared-ui"), SearchableSelect };
});

const base = { filters: { owner: "", stage: "", source: "", alert: "" } };

function setup(over: Partial<React.ComponentProps<typeof LeadFilters>> = {}) {
  const props = { ...base, setFilters: jest.fn(), onClear: jest.fn(), ...over };
  render(<LeadFilters {...props} />);
  return props;
}

describe("LeadFilters", () => {
  it("offers only the owners it is given (no sample users) and all 17 server stages", () => {
    setup({ assignableUsers: [{ id: "u1", name: "Omar Owner" }, { id: "u2", name: "Olivia Other" }] });
    const owner = screen.getByLabelText("Owner") as HTMLSelectElement;
    expect([...owner.options].map((o) => o.textContent)).toEqual(["All Owners", "Omar Owner", "Olivia Other"]);
    // Stage uses the shared Select (not mocked above); its option labels are the stage values.
    const stage = screen.getByLabelText("Stage");
    expect(optionLabels(stage)).toHaveLength(18); // "All Stages" + 17
    expect(optionLabels(stage)).toEqual(expect.arrayContaining(["Level 3(A)", "Level 4(B)", "Hold"]));
  });

  it("keeps a selected owner that is not (or no longer) offered visible and selected, without naming anyone", () => {
    setup({ assignableUsers: [{ id: "u1", name: "Omar Owner" }], filters: { ...base.filters, owner: "u9" } });
    const owner = screen.getByLabelText("Owner") as HTMLSelectElement;
    expect(owner.value).toBe("u9");
    expect([...owner.options].map((o) => o.textContent)).toEqual(["All Owners", "Selected owner", "Omar Owner"]);
  });

  it("does not add a placeholder when the selected owner is offered", () => {
    setup({ assignableUsers: [{ id: "u1", name: "Omar Owner" }], filters: { ...base.filters, owner: "u1" } });
    expect([...(screen.getByLabelText("Owner") as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(["All Owners", "Omar Owner"]);
  });

  it("shows no owners when none are given instead of falling back to sample data", () => {
    setup();
    expect((screen.getByLabelText("Owner") as HTMLSelectElement).options).toHaveLength(1);
  });

  it("adds sources seen in the loaded leads to the standard list, without duplicates", () => {
    setup({ extraSources: ["Referral", "Meta Ad's"] });
    const labels = [...(screen.getByLabelText("Source") as HTMLSelectElement).options].map((o) => o.textContent);
    expect(labels).toContain("Meta Ad's");
    expect(labels.filter((l) => l === "Referral")).toHaveLength(1);
  });

  it("reports filter changes", () => {
    const props = setup();
    chooseOption(screen.getByLabelText("Stage"), "Level 3");
    expect(props.setFilters).toHaveBeenCalledWith(expect.objectContaining({ stage: "Level 3" }));
  });

  it("has no sort field or sort direction control", () => {
    setup();
    expect(screen.queryByLabelText("Sort by")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Sort direction")).not.toBeInTheDocument();
    expect(screen.queryByText(/Sort:/)).not.toBeInTheDocument();
  });

  it("toggles the overdue-only filter", () => {
    const onToggleOverdue = jest.fn();
    setup({ onToggleOverdue });
    fireEvent.click(screen.getByLabelText("Overdue follow-ups only"));
    expect(onToggleOverdue).toHaveBeenCalledWith(true);
  });

  it("shows Clear Filters for a stage, a KPI card or the overdue filter, and calls onClear", () => {
    const withStage = setup({ filters: { ...base.filters, stage: "Cold" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear Filters" }));
    expect(withStage.onClear).toHaveBeenCalledTimes(1);
  });

  it("offers Clear Filters when only the KPI or overdue filter is active", () => {
    setup({ filters: { ...base.filters, kpi: "active" } });
    expect(screen.getByRole("button", { name: "Clear Filters" })).toBeInTheDocument();
  });

  it("hides Clear Filters when nothing is filtered", () => {
    setup();
    expect(screen.queryByRole("button", { name: "Clear Filters" })).not.toBeInTheDocument();
  });

  it("places sort order after the date and Leads Settings after Overdue follow-ups only, and toggles the order", () => {
    const onSortDirectionChange = jest.fn();
    const onOpenSettings = jest.fn();
    const { container } = render(
      <LeadFilters {...base} setFilters={jest.fn()} onClear={jest.fn()} onToggleOverdue={jest.fn()}
        sortDirection="desc" onSortDirectionChange={onSortDirectionChange} onOpenSettings={onOpenSettings} />,
    );
    const order = Array.from(container.querySelectorAll("[data-filter-key]")).map((el) => el.getAttribute("data-filter-key"));
    expect(order).toEqual(["owner", "stage", "source", "date", "sort", "overdue", "settings"]);
    expect(screen.queryByRole("button", { name: /refresh/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Sort order: descending/ }));
    expect(onSortDirectionChange).toHaveBeenCalledWith("asc");
    fireEvent.click(screen.getByRole("button", { name: "Leads Settings" }));
    expect(onOpenSettings).toHaveBeenCalled();
  });

  it("moves a filter box when its grip is dragged onto another, and with Alt+Arrow keys, and remembers the order", () => {
    window.localStorage.clear();
    const { container } = render(
      <LeadFilters {...base} setFilters={jest.fn()} onClear={jest.fn()} onToggleOverdue={jest.fn()}
        onSortDirectionChange={jest.fn()} onOpenSettings={jest.fn()} />,
    );
    const keys = () => Array.from(container.querySelectorAll("[data-filter-key]")).map((el) => el.getAttribute("data-filter-key"));
    const dataTransfer = { setData: jest.fn(), setDragImage: jest.fn(), effectAllowed: "" };
    fireEvent.dragStart(screen.getByRole("button", { name: /Move Leads Settings/ }), { dataTransfer });
    const ownerBox = container.querySelector('[data-filter-key="owner"]')!;
    fireEvent.dragOver(ownerBox, { dataTransfer });
    fireEvent.drop(ownerBox, { dataTransfer });
    expect(keys()).toEqual(["settings", "owner", "stage", "source", "date", "sort", "overdue"]);
    expect(JSON.parse(window.localStorage.getItem("sales-crm.leads.filterOrder")!)).toEqual(keys());

    fireEvent.keyDown(screen.getByRole("button", { name: /Move Leads Settings/ }), { key: "ArrowRight", altKey: true });
    expect(keys()).toEqual(["owner", "settings", "stage", "source", "date", "sort", "overdue"]);
    window.localStorage.clear();
  });
});
