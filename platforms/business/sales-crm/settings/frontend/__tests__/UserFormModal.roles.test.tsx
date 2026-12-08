import { render } from "@testing-library/react";
import UserFormModal from "../components/UserFormModal";
import { getAllSelects, optionLabels } from "@apex/shared-ui/testing/select-helpers";

const EXPECTED = ["SUPER ADMIN", "ADMIN", "MANAGER", "TL", "EMPLOYEE"];

describe("UserFormModal role names", () => {
  it("uses the canonical labels and none of the retired wording", () => {
    const { container } = render(<UserFormModal onClose={() => undefined} onSave={() => undefined} />);
    // Every option of every drop-down in the form (the shared Select renders its options only when open).
    const text = getAllSelects(container).flatMap((trigger) => optionLabels(trigger));
    for (const label of EXPECTED) expect(text).toContain(label);
    for (const retired of ["Super Admin", "Superadmin", "Team Lead", "Team Leader", "Employee", "Manager", "Admin"]) {
      expect(text).not.toContain(retired);
    }
  });
});
