import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CrmDialog from "../CrmDialog";

let mockActions: string[] = ["followups.manage"];
jest.mock("@apex/sales-crm-shared/api", () => ({
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));

function Harness({ busy = false, requiredAction }: { busy?: boolean; requiredAction?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open dialog</button>
      {open && (
        <CrmDialog id="demo" title="Demo dialog" subtitle="A subtitle" busy={busy} requiredAction={requiredAction} onClose={() => setOpen(false)} footer={<><button type="button">Cancel</button><button type="button">Save</button></>}>
          <label>Name<input data-autofocus /></label>
        </CrmDialog>
      )}
    </>
  );
}

beforeEach(() => { mockActions = ["followups.manage"]; });

describe("CrmDialog (shared)", () => {
  it("is a labelled modal dialog with a subtitle, a named close button and the full-screen-on-phones class", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Open dialog" }));
    const dialog = screen.getByRole("dialog", { name: "Demo dialog" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog.className).toMatch(/crm-dialog/);
    expect(screen.getByText("A subtitle")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close dialog" })).toBeInTheDocument();
  });

  it("moves focus to the marked field, keeps Tab and Shift+Tab inside, and returns focus when × closes it", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Open dialog" });
    await user.click(opener);
    expect(screen.getByLabelText("Name")).toHaveFocus();
    // Close, Name, Cancel, Save and back to Close: the focus never leaves the dialog.
    await user.tab(); expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.tab(); expect(screen.getByRole("button", { name: "Save" })).toHaveFocus();
    await user.tab(); expect(screen.getByRole("button", { name: "Close dialog" })).toHaveFocus();
    await user.tab({ shift: true }); expect(screen.getByRole("button", { name: "Save" })).toHaveFocus();
    // A form dialog keeps what was typed: Escape does nothing, only × or Cancel close it.
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it("while a save is running Escape and the close button do nothing", async () => {
    const user = userEvent.setup();
    render(<Harness busy />);
    await user.click(screen.getByRole("button", { name: "Open dialog" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Close dialog" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("closes itself when the person loses the required action mid-session, and stays open while they keep it", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Harness requiredAction="followups.manage" />);
    await user.click(screen.getByRole("button", { name: "Open dialog" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    mockActions = [];
    rerender(<Harness requiredAction="followups.manage" />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("without a required action it stays open whatever the person's actions are", async () => {
    mockActions = [];
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Open dialog" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

// TechnoEdge Green spec, Pop-ups: how each kind of dialog may be dismissed.
function KindHarness({ kind }: { kind?: "info" | "form" | "confirm" }) {
  const [open, setOpen] = useState(true);
  return open ? (
    <CrmDialog id="kind" title="Kind dialog" kind={kind} onClose={() => setOpen(false)} footer={<button type="button" onClick={() => setOpen(false)}>Cancel</button>}>
      <p>Body</p>
    </CrmDialog>
  ) : <p>closed</p>;
}
const overlayOf = () => screen.getByRole("dialog").parentElement as HTMLElement;

describe("CrmDialog dismissal by kind", () => {
  it("defaults to form: Escape and a press outside do nothing; × and Cancel close it", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<KindHarness />);
    expect(overlayOf()).toHaveAttribute("data-dialog-kind", "form");
    await user.keyboard("{Escape}");
    await user.pointer({ keys: "[MouseLeft]", target: overlayOf() });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(screen.getByText("closed")).toBeInTheDocument();
    unmount();
    render(<KindHarness kind="form" />);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("closed")).toBeInTheDocument();
  });

  it("info: a press outside closes it, a press inside does not", async () => {
    const user = userEvent.setup();
    render(<KindHarness kind="info" />);
    await user.pointer({ keys: "[MouseLeft]", target: screen.getByText("Body") });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.pointer({ keys: "[MouseLeft]", target: overlayOf() });
    expect(screen.getByText("closed")).toBeInTheDocument();
  });

  it("info: Escape closes it", async () => {
    const user = userEvent.setup();
    render(<KindHarness kind="info" />);
    await user.keyboard("{Escape}");
    expect(screen.getByText("closed")).toBeInTheDocument();
  });

  it("confirm: Escape is the safe cancel; a press outside does nothing", async () => {
    const user = userEvent.setup();
    render(<KindHarness kind="confirm" />);
    await user.pointer({ keys: "[MouseLeft]", target: overlayOf() });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.getByText("closed")).toBeInTheDocument();
  });
});
