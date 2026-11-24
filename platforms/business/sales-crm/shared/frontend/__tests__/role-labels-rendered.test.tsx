/**
 * Behavioural: the role names a person actually sees come from the canonical CRM mapping (ROLE_LABELS), in the components that
 * render a role choice. The source-scanning guard in role-labels.test.ts is only the narrow architectural backstop.
 */
import { render, screen, within } from "@testing-library/react";
import ProfileModal from "../../../analytics/frontend/components/ProfileModal";
import UserFormModal from "../../../settings/frontend/components/UserFormModal";

const EXPECTED = ["SUPER ADMIN", "ADMIN", "MANAGER", "TL", "EMPLOYEE"];

describe("rendered role names", () => {
  it("the report-profile Target Role choices show the canonical labels", () => {
    render(<ProfileModal onClose={() => undefined} onSave={() => undefined} />);
    const select = screen.getByText("Target Role").parentElement!.querySelector("select")!;
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(EXPECTED);
  });

  it("the user form role choices use the same labels, and none of the retired wording", () => {
    const { container } = render(<UserFormModal onClose={() => undefined} onSave={() => undefined} />);
    const text = Array.from(container.querySelectorAll("option")).map((o) => o.textContent ?? "");
    for (const label of EXPECTED) expect(text).toContain(label);
    for (const retired of ["Super Admin", "Superadmin", "Team Lead", "Team Leader", "Employee", "Manager", "Admin"]) expect(text).not.toContain(retired);
  });
});
