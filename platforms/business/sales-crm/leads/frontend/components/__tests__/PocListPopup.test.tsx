import { useRef } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import PocListPopup from "../PocListPopup";

// The POCs pop-up (owner, 17 Dec 2026): a narrow card centred under the contact block, with a title bar and a close button.
const onSave = jest.fn(async () => {});
const onClose = jest.fn();
function Host({ rect }: { rect: Partial<DOMRect> }) {
  const anchor = useRef<HTMLDivElement>(null);
  return <><div ref={(el) => { anchor.current = el; if (el) el.getBoundingClientRect = () => rect as DOMRect; }} />
    <PocListPopup anchor={anchor} mainPoc="Asha" initial={{}} canEdit onSave={onSave} onClose={onClose} /></>;
}
beforeEach(() => { jest.clearAllMocks(); window.innerWidth = 1440; window.innerHeight = 900; });

it("is 340px wide and centred under the block", () => {
  render(<Host rect={{ left: 300, width: 400, bottom: 400 }} />);
  expect(screen.getByRole("dialog", { name: "POCs" })).toHaveStyle({ width: "340px", left: "330px", top: "406px" });
});

it("stays inside a phone screen", () => {
  window.innerWidth = 340; window.innerHeight = 600;
  render(<Host rect={{ left: 12, width: 316, bottom: 590 }} />);
  const box = screen.getByRole("dialog", { name: "POCs" });
  expect(box).toHaveStyle({ width: "316px", left: "12px" });
  expect(parseFloat(box.style.top)).toBeLessThan(600);
});

it("closes with ×, and saves what was typed", async () => {
  render(<Host rect={{ left: 300, width: 400, bottom: 400 }} />);
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("POC 2"), { target: { value: "Ravi" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith({ "POC 2": "Ravi" }));
  fireEvent.click(screen.getByRole("button", { name: "Close POCs" }));
  expect(onClose).toHaveBeenCalled();
});
