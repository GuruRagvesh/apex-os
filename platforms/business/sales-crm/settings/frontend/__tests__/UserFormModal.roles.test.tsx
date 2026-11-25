import { render } from "@testing-library/react";
import UserFormModal from "../components/UserFormModal";

const EXPECTED = ["SUPER ADMIN", "ADMIN", "MANAGER", "TL", "EMPLOYEE"];

describe("UserFormModal role names", () => {
  it("uses the canonical labels and none of the retired wording", () => {
    const { container } = render(<UserFormModal onClose={() => undefined} onSave={() => undefined} />);
    const text = Array.from(container.querySelectorAll("option")).map((option) => option.textContent ?? "");
    for (const label of EXPECTED) expect(text).toContain(label);
    for (const retired of ["Super Admin", "Superadmin", "Team Lead", "Team Leader", "Employee", "Manager", "Admin"]) {
      expect(text).not.toContain(retired);
    }
  });
});
