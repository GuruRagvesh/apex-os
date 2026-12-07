/**
 * WP-20 S7: ConfirmModal is rendered through CrmDialog, so it has real dialog semantics and keyboard behaviour.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import ConfirmModal from "../ConfirmModal";

jest.mock("@apex/sales-crm-shared/api", () => ({
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: ["crm.workspace.open"] } }),
}));

function Host(props: Partial<React.ComponentProps<typeof ConfirmModal>> & { startOpen?: boolean }) {
  const [open, setOpen] = useState(props.startOpen ?? true);
  return (
    <div>
      <button onClick={() => setOpen(true)}>Delete record</button>
      {open && <ConfirmModal title="Delete this record?" message="This cannot be undone." {...props} onConfirm={props.onConfirm ?? jest.fn()} onCancel={() => { props.onCancel?.(); setOpen(false); }} />}
    </div>
  );
}

describe("dialog semantics", () => {
  it("is a modal dialog labelled by its title, with the message as its body", () => {
    render(<Host />);
    const dialog = screen.getByRole("dialog", { name: "Delete this record?" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveTextContent("This cannot be undone.");
  });

  it("focus moves into the dialog on open", () => {
    render(<Host />);
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });

  it("Escape cancels", () => {
    const onCancel = jest.fn();
    render(<Host onCancel={onCancel} />);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("focus returns to the control that opened it", () => {
    render(<Host startOpen={false} />);
    const opener = screen.getByRole("button", { name: "Delete record" });
    opener.focus();
    fireEvent.click(opener);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(opener).toHaveFocus();
  });

  it("Tab stays inside: from the last control to the first, and Shift+Tab back", () => {
    render(<Host />);
    const dialog = screen.getByRole("dialog");
    const nodes = Array.from(dialog.querySelectorAll<HTMLElement>("button:not([disabled]), input"));
    nodes[nodes.length - 1].focus();
    fireEvent.keyDown(document.activeElement as Element, { key: "Tab" });
    expect(document.activeElement).toBe(nodes[0]);
    fireEvent.keyDown(document.activeElement as Element, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(nodes[nodes.length - 1]);
  });

  it("has a close button with an accessible name", () => {
    render(<Host />);
    expect(screen.getByRole("button", { name: "Close dialog" })).toBeInTheDocument();
  });
});

describe("actions", () => {
  it("Confirm and Cancel call their handlers; labels and variants are honoured", () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    render(<Host onConfirm={onConfirm} onCancel={onCancel} confirmLabel="Delete" cancelLabel="Keep" variant="danger" />);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("the action buttons sit in the shared modal footer (which gets the 44px sizing below 1024px)", () => {
    render(<Host />);
    const confirm = screen.getByRole("button", { name: "Confirm" });
    expect(confirm.closest("[class*='ui-modal-footer']")).not.toBeNull();
    expect(confirm.className).toMatch(/ui-btn/);
    expect(screen.getByRole("button", { name: "Cancel" }).closest("[class*='ui-modal-footer']")).not.toBeNull();
  });

  it("requireType: Confirm stays disabled until the exact text is typed, and the field takes focus first", () => {
    const onConfirm = jest.fn();
    render(<Host requireType="DELETE" onConfirm={onConfirm} />);
    const input = screen.getByRole("textbox", { name: "Type DELETE to confirm" });
    expect(input).toHaveFocus();
    const confirm = screen.getByRole("button", { name: "Confirm" });
    expect(confirm).toBeDisabled();
    fireEvent.change(input, { target: { value: "delete" } });
    expect(confirm).toBeDisabled();
    fireEvent.change(input, { target: { value: "DELETE" } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("two confirmation dialogs get different title ids", () => {
    render(<><Host /><Host /></>);
    const ids = screen.getAllByRole("dialog").map((dialog) => dialog.getAttribute("aria-labelledby"));
    expect(new Set(ids).size).toBe(2);
  });
});
