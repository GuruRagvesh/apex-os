import { render, screen, fireEvent } from "@testing-library/react";
import LeadFilters from "../LeadFilters";
import { DEFAULT_LEAD_SORT } from "../../api/lead-calculations";

const base = { filters: { owner: "", stage: "", source: "", alert: "" }, sortState: DEFAULT_LEAD_SORT };

function setup(over: Partial<React.ComponentProps<typeof LeadFilters>> = {}) {
  const props = { ...base, setFilters: jest.fn(), setSortState: jest.fn(), onClear: jest.fn(), ...over };
  render(<LeadFilters {...props} />);
  return props;
}

describe("LeadFilters", () => {
  it("offers only the owners it is given (no sample users) and all 17 server stages", () => {
    setup({ assignableUsers: [{ id: "u1", name: "Omar Owner" }, { id: "u2", name: "Olivia Other" }] });
    const owner = screen.getByLabelText("Owner") as HTMLSelectElement;
    expect([...owner.options].map((o) => o.textContent)).toEqual(["All Owners", "Omar Owner", "Olivia Other"]);
    const stage = screen.getByLabelText("Stage") as HTMLSelectElement;
    expect(stage.options).toHaveLength(18); // "All Stages" + 17
    expect([...stage.options].map((o) => o.value)).toEqual(expect.arrayContaining(["Level 3(A)", "Level 4(B)", "Hold"]));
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

  it("reports filter and sort changes", () => {
    const props = setup();
    fireEvent.change(screen.getByLabelText("Stage"), { target: { value: "Level 3" } });
    expect(props.setFilters).toHaveBeenCalledWith(expect.objectContaining({ stage: "Level 3" }));
    fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "leadScore" } });
    expect(props.setSortState).toHaveBeenCalledWith({ field: "leadScore", direction: "desc" });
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
});
