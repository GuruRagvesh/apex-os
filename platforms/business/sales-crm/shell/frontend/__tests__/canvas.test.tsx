/**
 * Slice 6: the document canvas. While a Sales CRM page is mounted, <html> carries the CRM theme's canvas class (so the page
 * behind the CRM surface, the scrollbar track and the overscroll area are not Apex OS's black); leaving the CRM restores
 * exactly what was there.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { act, render } from "@testing-library/react";
import { CANVAS_ATTRIBUTE, useCrmCanvas, type CanvasPalette, type CanvasTheme } from "../lib/canvas";

jest.mock("../styles/tokens.module.css", () => ({ __esModule: true, default: { crmCanvasLight: "crmCanvasLight", crmCanvasDark: "crmCanvasDark", crmCanvasGreen: "crmCanvasGreen", salesCrmRoot: "salesCrmRoot" } }));

function Probe({ theme }: { theme: CanvasTheme }) {
  useCrmCanvas(theme);
  return <div>crm</div>;
}
const html = () => document.documentElement;
const canvasClasses = () => Array.from(html().classList).filter((c) => c.startsWith("crmCanvas"));

beforeEach(() => { html().className = ""; html().removeAttribute(CANVAS_ATTRIBUTE); html().setAttribute("data-theme", "john-wick-dark"); });

describe("canvas lifecycle", () => {
  it("light theme puts the light canvas marker on <html>", () => {
    render(<Probe theme="light" />);
    expect(canvasClasses()).toEqual(["crmCanvasLight"]);
    expect(html()).toHaveAttribute(CANVAS_ATTRIBUTE, "light");
  });

  it("dark theme puts the dark canvas marker on <html>", () => {
    render(<Probe theme="dark" />);
    expect(canvasClasses()).toEqual(["crmCanvasDark"]);
    expect(html()).toHaveAttribute(CANVAS_ATTRIBUTE, "dark");
  });

  it("switching themes updates at once with no stale or duplicate class", () => {
    const { rerender } = render(<Probe theme="dark" />);
    rerender(<Probe theme="light" />);
    expect(canvasClasses()).toEqual(["crmCanvasLight"]);
    rerender(<Probe theme="dark" />);
    rerender(<Probe theme="light" />);
    rerender(<Probe theme="dark" />);
    expect(canvasClasses()).toEqual(["crmCanvasDark"]);
    expect(html()).toHaveAttribute(CANVAS_ATTRIBUTE, "dark");
  });

  it("leaving the CRM removes the marker and leaves Apex OS's own attributes untouched", () => {
    html().classList.add("apex-owned");
    const { unmount } = render(<Probe theme="light" />);
    unmount();
    expect(canvasClasses()).toEqual([]);
    expect(html()).not.toHaveAttribute(CANVAS_ATTRIBUTE);
    expect(html()).toHaveAttribute("data-theme", "john-wick-dark");
    expect(html().classList.contains("apex-owned")).toBe(true);
  });

  it("restores a pre-existing marker value instead of deleting it", () => {
    html().setAttribute(CANVAS_ATTRIBUTE, "previous");
    const { unmount } = render(<Probe theme="light" />);
    unmount();
    expect(html()).toHaveAttribute(CANVAS_ATTRIBUTE, "previous");
  });

  it("writes no inline style on <html> or <body>", () => {
    const { unmount } = render(<Probe theme="light" />);
    expect(html().getAttribute("style")).toBeNull();
    expect(document.body.getAttribute("style")).toBeNull();
    unmount();
  });

  it("a route that never mounts the CRM is unaffected", () => {
    render(<div>apex page</div>);
    expect(canvasClasses()).toEqual([]);
    expect(html()).not.toHaveAttribute(CANVAS_ATTRIBUTE);
  });

  it("keeps working across a re-mount (navigate away and back)", () => {
    const first = render(<Probe theme="dark" />);
    first.unmount();
    act(() => { render(<Probe theme="light" />); });
    expect(canvasClasses()).toEqual(["crmCanvasLight"]);
  });
});

describe("canvas CSS contract", () => {
  const css = readFileSync(join(__dirname, "..", "styles", "tokens.module.css"), "utf8").replace(/\r\n/g, "\n");
  const token = (theme: "light" | "dark", name: string) => {
    const block = theme === "light"
      ? css.match(/\.salesCrmRoot \{([\s\S]*?)\n\}/)![1]
      : css.match(/\.salesCrmRoot\[data-salescrm-theme="dark"\] \{([\s\S]*?)\n\}/)![1];
    return block.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`))![1].toUpperCase();
  };
  const rule = (selector: string) => css.match(new RegExp(`${selector.replace(/[.]/g, "\\.")} \\{([^}]*)\\}`))?.[1] ?? "";

  it.each(["light", "dark"] as const)("%s canvas, body and scrollbar use the theme's own token values", (theme) => {
    const cls = theme === "light" ? "html.crmCanvasLight" : "html.crmCanvasDark";
    const bg = token(theme, "color-bg").toUpperCase();
    expect(rule(cls)).toMatch(new RegExp(`background-color:\\s*${bg}`, "i"));
    expect(rule(`${cls} body`)).toMatch(new RegExp(`background-color:\\s*${bg}`, "i"));
    expect(rule(cls)).toMatch(new RegExp(`color-scheme:\\s*${theme}`));
    // scrollbar-color: thumb then track = text-secondary then surface-muted
    expect(rule(cls)).toMatch(new RegExp(`scrollbar-color:\\s*${token(theme, "color-text-secondary")}\\s+${token(theme, "color-surface-muted")}`, "i"));
  });

  it("is never an unconditional global body rule and never hard-codes pure black or white", () => {
    expect(css).not.toMatch(/^\s*(html|body)\s*\{/m);
    expect(rule("html.crmCanvasLight") + rule("html.crmCanvasDark")).not.toMatch(/#(000|000000|FFF|FFFFFF)\b/i);
  });

  it("the CRM root gives every nested scroller a theme-token scrollbar", () => {
    expect(css).toMatch(/scrollbar-color:\s*var\(--color-text-secondary\)\s+var\(--color-surface-muted\)/);
  });

  it("the shell fills at least the viewport height (short pages)", () => {
    const shell = readFileSync(join(__dirname, "..", "styles", "shell.module.css"), "utf8");
    expect(shell).toMatch(/\.shell \{[^}]*min-height:\s*100vh/);
    expect(shell).toMatch(/\.shell-main \{[^}]*min-height:\s*100vh/);
  });

  it("light controls stay light: the form-control override is still in place", () => {
    expect(css).toMatch(/\.salesCrmRoot\[data-salescrm-theme="light"\][\s\S]*color-scheme:\s*light/);
  });
});

describe("shell wiring", () => {
  it("the shell calls the single canvas hook", () => {
    const source = readFileSync(join(__dirname, "..", "components", "SalesCrmShell.tsx"), "utf8");
    expect(source).toMatch(/useCrmCanvas\(theme, palette\)/);
    expect(source).not.toMatch(/document\.(body|documentElement)\.style/);
  });
});

// TechnoEdge Green (html[data-palette="green"]): the green canvas replaces the light one; Night Blue light/dark are untouched.
function PaletteProbe({ theme, palette }: { theme: CanvasTheme; palette: CanvasPalette }) {
  useCrmCanvas(theme, palette);
  return <div>crm</div>;
}

describe("green canvas", () => {
  it("Green puts exactly the green canvas on <html>, whatever the saved CRM theme", () => {
    const { rerender } = render(<PaletteProbe theme="dark" palette="green" />);
    expect(canvasClasses()).toEqual(["crmCanvasGreen"]);
    expect(html()).toHaveAttribute(CANVAS_ATTRIBUTE, "green");
    rerender(<PaletteProbe theme="light" palette="green" />);
    expect(canvasClasses()).toEqual(["crmCanvasGreen"]);
  });

  it("turning Green off goes straight back to the theme's own canvas, and leaving removes it", () => {
    const { rerender, unmount } = render(<PaletteProbe theme="dark" palette="green" />);
    rerender(<PaletteProbe theme="dark" palette="default" />);
    expect(canvasClasses()).toEqual(["crmCanvasDark"]);
    expect(html()).toHaveAttribute(CANVAS_ATTRIBUTE, "dark");
    rerender(<PaletteProbe theme="light" palette="green" />);
    unmount();
    expect(canvasClasses()).toEqual([]);
    expect(html()).not.toHaveAttribute(CANVAS_ATTRIBUTE);
  });

  it("the green canvas CSS uses the Green block's own page, secondary-text and sunken values", () => {
    const css = readFileSync(join(__dirname, "..", "styles", "tokens.module.css"), "utf8").replace(/\r\n/g, "\n");
    const green = css.match(/:global\(html\[data-palette="green"\]\) \.salesCrmRoot \{([\s\S]*?)\n\}/)![1];
    const value = (name: string) => green.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`))![1].toUpperCase();
    const rule = css.match(/html\.crmCanvasGreen \{([^}]*)\}/)![1];
    expect(rule).toMatch(new RegExp(`background-color:\\s*${value("color-bg")}`, "i"));
    expect(rule).toMatch(/color-scheme:\s*light/);
    expect(rule).toMatch(new RegExp(`scrollbar-color:\\s*${value("color-text-secondary")}\\s+${value("color-surface-muted")}`, "i"));
    expect(css).toMatch(/html\.crmCanvasGreen body \{[^}]*background-color:\s*#F8FCFA/);
  });
});
