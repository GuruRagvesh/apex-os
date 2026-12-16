import { render, screen, fireEvent } from "@testing-library/react";
import { useState } from "react";
import LeadFilters from "../LeadFilters";
import { msOptions, msPick, msSelected, msTrigger } from "../../__tests__/select-helpers";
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
  // 2026-12-09: Owner, Stage and Source are multi-selects (searchable checkbox lists with Select All).
  it("offers only the owners it is given (no sample users) and all 17 server stages", () => {
    setup({ assignableUsers: [{ id: "u1", name: "Omar Owner" }, { id: "u2", name: "Olivia Other" }] });
    expect(msOptions("Owner")).toEqual(["Omar Owner", "Olivia Other"]);
    expect(msOptions("Stage")).toHaveLength(17);
    expect(msOptions("Stage")).toEqual(expect.arrayContaining(["Level 3(A)", "Level 4(B)", "Hold"]));
  });

  it("keeps a selected owner that is not (or no longer) offered visible and selected, without naming anyone", () => {
    setup({ assignableUsers: [{ id: "u1", name: "Omar Owner" }], filters: { ...base.filters, owner: "u9" } });
    expect(msSelected("Owner")).toBe("u9");
    expect(msOptions("Owner")).toEqual(["Selected owner", "Omar Owner"]);
  });

  it("does not add a placeholder when the selected owner is offered", () => {
    setup({ assignableUsers: [{ id: "u1", name: "Omar Owner" }, { id: "u2", name: "Olivia Other" }], filters: { ...base.filters, owner: "u1" } });
    expect(msOptions("Owner")).toEqual(["Omar Owner", "Olivia Other"]);
  });

  it("shows no owners when none are given instead of falling back to sample data", () => {
    setup();
    expect(msOptions("Owner")).toEqual([]);
  });

  it("offers only the fixed Lead Source list plus Not specified as sources (2026-12-11)", () => {
    setup();
    expect(msOptions("Source")).toEqual(["Self Source - LinkedIn", "LinkedIn Lead", "Reference", "Incoming", "Event", "Meta Ad's", "Google Ad's", "LinkedIn Paid Ad's", "Not specified"]);
  });

  it("shows All Sources with every source box unticked, and ticking one filters by it alone", () => {
    const props = setup();
    expect(msTrigger("Source")).toHaveTextContent("All Sources");
    fireEvent.click(msTrigger("Source"));
    const boxes = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="checkbox"][value]'));
    expect(boxes.length).toBe(9);
    expect(boxes.every((box) => !box.checked)).toBe(true);
    fireEvent.click(boxes.find((box) => box.value === "Reference")!);
    expect(props.setFilters).toHaveBeenLastCalledWith(expect.objectContaining({ source: "Reference" }));
  });

  it("keeps a source chosen earlier that is no longer offered visible and selected", () => {
    setup({ filters: { ...base.filters, source: "Website" } });
    expect(msOptions("Source")).toContain("Website");
    expect(msSelected("Source")).toBe("Website");
  });

  it("makes Owner and Stage single-select for an Employee (All first, one choice), and keeps Source multi-select", () => {
    const props = setup({ singleOwnerStage: true, assignableUsers: [{ id: "u1", name: "Omar Owner" }, { id: "u2", name: "Olivia Other" }] });
    fireEvent.click(msTrigger("Owner"));
    expect(screen.queryByText("Select All")).not.toBeInTheDocument();
    const radios = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="radio"]'));
    expect(radios().map((r) => (r.closest("label")?.textContent ?? "").trim())).toEqual(["All Owners", "Omar Owner", "Olivia Other"]);
    expect(radios()[0].checked).toBe(true);
    fireEvent.click(radios().find((r) => r.value === "u2")!);
    expect(props.setFilters).toHaveBeenLastCalledWith(expect.objectContaining({ owner: "u2" }));
    expect(msTrigger("Owner").getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(msTrigger("Stage"));
    fireEvent.click(radios().find((r) => r.value === "Cold")!);
    expect(props.setFilters).toHaveBeenLastCalledWith(expect.objectContaining({ stage: "Cold", stages: undefined }));

    fireEvent.click(msTrigger("Source"));
    expect(screen.getByText("Select All")).toBeInTheDocument();
    expect(radios()).toHaveLength(0);
  });

  it("returns an Employee's Owner filter to All Owners", () => {
    const props = setup({ singleOwnerStage: true, assignableUsers: [{ id: "u1", name: "Omar Owner" }], filters: { ...base.filters, owner: "u1" } });
    expect(msTrigger("Owner")).toHaveTextContent("Omar Owner");
    fireEvent.click(msTrigger("Owner"));
    fireEvent.click(screen.getByRole("radio", { name: "All Owners" }));
    expect(props.setFilters).toHaveBeenLastCalledWith(expect.objectContaining({ owner: "" }));
  });

  it("reports filter changes", () => {
    const props = setup({ assignableUsers: [{ id: "u1", name: "Omar Owner" }, { id: "u2", name: "Olivia Other" }] });
    msPick("Stage", "Level 3");
    expect(props.setFilters).toHaveBeenLastCalledWith(expect.objectContaining({ stage: "Level 3", stages: undefined }));
    msPick("Owner", "u2");
    expect(props.setFilters).toHaveBeenLastCalledWith(expect.objectContaining({ owner: "u2" }));
    msPick("Source", "Event");
    expect(props.setFilters).toHaveBeenLastCalledWith(expect.objectContaining({ source: "Event" }));
  });

  it("chooses several stages, owners and sources at once", () => {
    const seen: Array<Record<string, unknown>> = [];
    function Harness() {
      const [filters, setFilters] = useState<React.ComponentProps<typeof LeadFilters>["filters"]>(base.filters);
      return <LeadFilters filters={filters} setFilters={(next) => { seen.push(next as Record<string, unknown>); setFilters(next); }} onClear={() => undefined}
        assignableUsers={[{ id: "u1", name: "Omar Owner" }, { id: "u2", name: "Olivia Other" }, { id: "u3", name: "Uma Third" }]} />;
    }
    render(<Harness />);
    msPick("Stage", "Level 3", "Cold");
    expect(msSelected("Stage").split(",").sort()).toEqual(["Cold", "Level 3"]);
    msPick("Owner", "u1", "u3");
    expect(msSelected("Owner")).toBe("u1,u3");
    msPick("Source", "Reference", "Not specified");
    expect(seen.at(-1)).toEqual(expect.objectContaining({ owner: "u1,u3", source: "Reference|Not specified" }));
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
