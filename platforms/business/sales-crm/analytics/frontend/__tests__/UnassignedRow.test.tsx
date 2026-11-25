import { render, screen } from "@testing-library/react";
import { EmployeePerformanceTable } from "../components/ManagerParts";
import { UNASSIGNED_PERSON_ID } from "../lib/analytics-view";

const row = (personId: string, personName: string, newLeads: number) => ({ personId, personName, role: null, department: null, newLeads, calls: 0, connectedCalls: 0, otherCalls: 0, connectionRate: 0, stageChanges: 0, informationAdded: 0, engagementActivities: 0, onTimeFollowups: 0, completedLateFollowups: 0, pendingFollowups: 0, overdueFollowups: 0, missedFollowups: 0, conversionsPerformed: 0, pipelineOwned: null, revenueGenerated: null, currentLeadPortfolio: 0, totalActivity: newLeads });

describe("Employee performance: the Unassigned new-leads row", () => {
  it("is shown as a row, is not a person to drill into, and keeps the total reconciled", () => {
    const onPerson = jest.fn();
    const data: any = { personPerformance: [row("u1", "Uma", 2), row(UNASSIGNED_PERSON_ID, "Unassigned", 1)] };
    render(<EmployeePerformanceTable data={data} onPerson={onPerson} />);
    expect(screen.getByRole("button", { name: "Uma" })).toBeInTheDocument();
    expect(screen.getByText("Unassigned")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Unassigned" })).not.toBeInTheDocument();
    const cells = screen.getAllByRole("row").slice(1).map((tr) => tr.querySelectorAll("td")[1].textContent);
    expect(cells.map(Number).reduce((a, b) => a + b, 0)).toBe(3);
  });
});
