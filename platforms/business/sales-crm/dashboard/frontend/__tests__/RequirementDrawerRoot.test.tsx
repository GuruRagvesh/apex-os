/**
 * The requirement drawer is an information pop-up drawn inside the CRM root (where the CRM tokens and the Night Blue / Green theme live),
 * not on <body>, and its scrim closes it like every info pop-up: a press outside, Escape or ×.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { crmRoot } from "@apex/sales-crm-shared";
import RequirementDrawer from "../components/RequirementDrawer";

jest.mock("@apex/sales-crm-requirements", () => ({ RequirementDetail: () => <p>requirement detail</p> }));
jest.mock("@apex/sales-crm-shared", () => ({ ...jest.requireActual("@apex/sales-crm-shared"), LoadingSkeleton: () => <p>loading</p> }));

afterEach(() => { document.body.innerHTML = ""; });

function mountRoot() {
  const root = document.createElement("div");
  root.setAttribute("data-salescrm-theme", "light");
  document.body.appendChild(root);
  return root;
}

describe("RequirementDrawer portal", () => {
  it("renders inside the CRM root ([data-salescrm-theme]) when there is one", async () => {
    const root = mountRoot();
    const onClose = jest.fn();
    await act(async () => { render(<RequirementDrawer requirementId="r1" summary="Acme · Java" onClose={onClose} />, { container: root.appendChild(document.createElement("div")) }); });
    const dialog = screen.getByRole("dialog", { name: "Requirement" });
    expect(root).toContainElement(dialog);
    expect(crmRoot()).toBe(root);
    expect(dialog.parentElement).toHaveAttribute("data-dialog-kind", "info");
  });

  it("falls back to <body> in an isolated render", () => {
    expect(crmRoot()).toBe(document.body);
  });

  it("closes on a press on the scrim and on Escape, not on a press inside", async () => {
    const root = mountRoot();
    const onClose = jest.fn();
    await act(async () => { render(<RequirementDrawer requirementId="r1" summary="s" onClose={onClose} />, { container: root.appendChild(document.createElement("div")) }); });
    const dialog = screen.getByRole("dialog", { name: "Requirement" });
    fireEvent.mouseDown(dialog);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(dialog.parentElement as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("the scrim blurs the screen behind it", () => {
    const css = readFileSync(join(__dirname, "..", "styles", "sales-analytics.module.css"), "utf8");
    expect(css).toMatch(/\.drawerOverlay \{[^}]*backdrop-filter: blur\(3px\)/);
  });
});
