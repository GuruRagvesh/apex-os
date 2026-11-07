import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Users } from "lucide-react";
import StatStrip from "../StatStrip";

const items = [
  { key: "total", label: "Total Clients", value: 12, tone: "primary" as const, Icon: Users },
  { key: "repeat", label: "Repeat Clients", value: 3, tone: "success" as const },
  { key: "unknown", label: "Average rating", value: null },
];

describe("StatStrip", () => {
  it("writes every label and figure as text, in a named group, and shows an en dash for an unknown figure", () => {
    render(<StatStrip label="Client figures" items={items} />);
    const group = screen.getByRole("group", { name: "Client figures" });
    expect(group).toHaveTextContent("Total Clients");
    expect(group).toHaveTextContent("12");
    expect(group).toHaveTextContent("Repeat Clients");
    expect(group).toHaveTextContent("3");
    expect(screen.getByText("–")).toBeInTheDocument();
  });

  it("is read-only without onSelect: no buttons", () => {
    render(<StatStrip label="Client figures" items={items} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("with onSelect each card is a real button that reports its key and shows the current one as pressed", async () => {
    const user = userEvent.setup();
    const onSelect = jest.fn();
    render(<StatStrip label="Client figures" items={items} active="repeat" onSelect={onSelect} />);
    const repeat = screen.getByRole("button", { name: /Repeat Clients/ });
    expect(repeat).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /Total Clients/ })).toHaveAttribute("aria-pressed", "false");
    await user.click(screen.getByRole("button", { name: /Total Clients/ }));
    expect(onSelect).toHaveBeenCalledWith("total");
  });
});
