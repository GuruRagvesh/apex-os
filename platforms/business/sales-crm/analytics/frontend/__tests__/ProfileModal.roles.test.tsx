import { render, screen, within } from "@testing-library/react";
import ProfileModal from "../components/ProfileModal";

const EXPECTED = ["SUPER ADMIN", "ADMIN", "MANAGER", "TL", "EMPLOYEE"];

describe("ProfileModal role names", () => {
  it("shows the canonical labels in Target Role", () => {
    render(<ProfileModal onClose={() => undefined} onSave={() => undefined} />);
    const select = screen.getByText("Target Role").parentElement!.querySelector("select")!;
    expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual(EXPECTED);
  });
});
