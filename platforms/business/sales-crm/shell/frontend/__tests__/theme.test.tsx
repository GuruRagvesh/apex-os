/**
 * WP-20 S7 F-U15: the Sales CRM theme provider reads its theme with useSyncExternalStore.
 * The server snapshot is always "light"; a stored or system-preferred theme is applied after hydration with no mismatch warning.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { act } from "react";
import { TextDecoder, TextEncoder } from "util";
import { hydrateRoot, createRoot } from "react-dom/client";
import { ThemeProvider, getPaletteSnapshot, getServerPaletteSnapshot, getServerThemeSnapshot, getThemeSnapshot, useTheme } from "../lib/theme";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
// react-dom/server needs these in jsdom; it is loaded after they exist.
Object.assign(globalThis, { TextEncoder, TextDecoder });
const { renderToString } = require("react-dom/server") as typeof import("react-dom/server");

function Probe() {
  const { theme, toggleTheme, setTheme } = useTheme();
  return (
    <div>
      <span data-testid="theme" data-salescrm-theme={theme}>{theme}</span>
      <button onClick={toggleTheme}>toggle</button>
      <button onClick={() => setTheme("light")}>light</button>
      <button onClick={() => setTheme("dark")}>dark</button>
    </div>
  );
}
const App = () => <ThemeProvider><Probe /></ThemeProvider>;

function mockSystemPrefersDark(dark: boolean) {
  const listeners = new Set<() => void>();
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: query.includes("dark") ? dark : false,
    media: query,
    addEventListener: (_: string, cb: () => void) => listeners.add(cb),
    removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
  })) as any;
  return { change: (next: boolean) => { dark = next; listeners.forEach((cb) => cb()); } };
}
const text = (container: HTMLElement) => container.querySelector('[data-testid="theme"]')?.textContent;

let consoleError: jest.SpyInstance;
beforeEach(() => {
  localStorage.clear();
  mockSystemPrefersDark(false);
  consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => { consoleError.mockRestore(); document.body.innerHTML = ""; });

describe("F-U15 theme provider", () => {
  it("keeps CRM light-theme form controls light even when Apex OS is globally dark", () => {
    const css = readFileSync(join(__dirname, "..", "styles", "tokens.module.css"), "utf8");
    expect(css).toMatch(/\.salesCrmRoot\[data-salescrm-theme="light"\][\s\S]*:global\(input/);
    expect(css).toMatch(/background-color:\s*var\(--color-surface\)\s*!important/);
    expect(css).toMatch(/color:\s*var\(--color-text-primary\)\s*!important/);
    expect(css).toMatch(/border-color:\s*var\(--color-border\)\s*!important/);
    expect(css).toMatch(/color-scheme:\s*light/);
    expect(css).toMatch(/:global\(option\)/);
  });

  it("holds no effect or copied state: the theme is read through useSyncExternalStore only", () => {
    const source = readFileSync(join(__dirname, "..", "lib", "theme.tsx"), "utf8");
    expect(source).toMatch(/useSyncExternalStore\(subscribeToTheme, getThemeSnapshot, getServerThemeSnapshot\)/);
    expect(source).not.toMatch(/\buseEffect\b|\buseState\b|\buseLayoutEffect\b/);
  });

  it("the server snapshot is always light, whatever is stored or preferred", () => {
    localStorage.setItem("salescrm-theme", "dark");
    mockSystemPrefersDark(true);
    expect(getServerThemeSnapshot()).toBe("light");
    expect(text(Object.assign(document.createElement("div"), { innerHTML: renderToString(<App />) }))).toBe("light");
  });

  it("server-rendered HTML is light even when dark is stored (nothing to mismatch against)", () => {
    localStorage.setItem("salescrm-theme", "dark");
    const html = renderToString(<App />);
    expect(html).toContain('data-salescrm-theme="light"');
    expect(html).not.toContain('data-salescrm-theme="dark"');
  });

  it("hydrating server HTML with dark stored applies dark afterwards and raises no hydration warning", async () => {
    localStorage.setItem("salescrm-theme", "dark");
    const container = document.createElement("div");
    document.body.appendChild(container);
    container.innerHTML = renderToString(<App />); // what the server sent: light
    expect(text(container)).toBe("light");
    await act(async () => { hydrateRoot(container, <App />); });
    expect(text(container)).toBe("dark");
    const warnings = consoleError.mock.calls.map((call) => String(call[0]));
    expect(warnings.filter((message) => /hydrat|did not match|mismatch|Text content/i.test(message))).toEqual([]);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("hydrating with nothing stored and no dark preference stays light, with no warning", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    container.innerHTML = renderToString(<App />);
    await act(async () => { hydrateRoot(container, <App />); });
    expect(text(container)).toBe("light");
    expect(consoleError).not.toHaveBeenCalled();
  });

  it.each([
    ["a stored dark choice", () => { localStorage.setItem("salescrm-theme", "dark"); mockSystemPrefersDark(false); }, "dark"],
    ["a stored light choice over a dark system preference", () => { localStorage.setItem("salescrm-theme", "light"); mockSystemPrefersDark(true); }, "light"],
    ["no choice and a dark system preference", () => { mockSystemPrefersDark(true); }, "dark"],
    ["no choice and a light system preference", () => { mockSystemPrefersDark(false); }, "light"],
    ["a junk stored value falls back to the system preference", () => { localStorage.setItem("salescrm-theme", "purple"); mockSystemPrefersDark(true); }, "dark"],
  ])("client snapshot: %s", async (_label, arrange, expected) => {
    arrange();
    expect(getThemeSnapshot()).toBe(expected);
    const container = document.createElement("div");
    document.body.appendChild(container);
    await act(async () => { createRoot(container).render(<App />); });
    expect(text(container)).toBe(expected);
  });

  it("choosing a theme persists it and updates every reader; toggling flips it", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    await act(async () => { createRoot(container).render(<App />); });
    const click = async (label: string) => { await act(async () => { (Array.from(container.querySelectorAll("button")).find((b) => b.textContent === label) as HTMLElement).click(); }); };
    await click("dark");
    expect(text(container)).toBe("dark");
    expect(localStorage.getItem("salescrm-theme")).toBe("dark");
    await click("toggle");
    expect(text(container)).toBe("light");
    expect(localStorage.getItem("salescrm-theme")).toBe("light");
    await click("toggle");
    expect(text(container)).toBe("dark");
  });

  it("a change made in another tab (a storage event) is picked up", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    await act(async () => { createRoot(container).render(<App />); });
    expect(text(container)).toBe("light");
    await act(async () => {
      localStorage.setItem("salescrm-theme", "dark");
      window.dispatchEvent(new StorageEvent("storage", { key: "salescrm-theme", newValue: "dark" }));
    });
    expect(text(container)).toBe("dark");
  });

  it("with nothing saved, a change of the system preference is followed", async () => {
    const system = mockSystemPrefersDark(false);
    const container = document.createElement("div");
    document.body.appendChild(container);
    await act(async () => { createRoot(container).render(<App />); });
    expect(text(container)).toBe("light");
    await act(async () => { system.change(true); });
    expect(text(container)).toBe("dark");
  });

  it("storage that throws (private browsing) does not break the provider; a choice still lasts for the page", async () => {
    const getItem = jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
    const setItem = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("denied"); });
    const container = document.createElement("div");
    document.body.appendChild(container);
    await act(async () => { createRoot(container).render(<App />); });
    expect(text(container)).toBe("light");
    await act(async () => { (Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "dark") as HTMLElement).click(); });
    expect(text(container)).toBe("dark");
    getItem.mockRestore(); setItem.mockRestore();
    // leave the module's in-memory fallback clean for other tests
    await act(async () => { (Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "light") as HTMLElement).click(); });
    localStorage.clear();
  });

  it("never writes the theme to <html> or <body> (the CRM theme stays inside its own wrapper)", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    await act(async () => { createRoot(container).render(<App />); });
    await act(async () => { (Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "dark") as HTMLElement).click(); });
    expect(document.documentElement.getAttribute("data-theme")).toBeNull();
    expect(document.documentElement.hasAttribute("data-salescrm-theme")).toBe(false);
    expect(document.body.hasAttribute("data-salescrm-theme")).toBe(false);
  });
});

// TechnoEdge Green: Apex Settings puts data-palette="green" on <html>; the CRM follows it at once, renders light while it is on, and keeps
// the person's own CRM light/dark choice for when it is off again.
function PaletteProbe() {
  const { theme, savedTheme, palette } = useTheme();
  return <span data-testid="palette">{`${palette}:${theme}:${savedTheme}`}</span>;
}
const paletteText = (container: HTMLElement) => container.querySelector('[data-testid="palette"]')?.textContent;
const PaletteApp = () => <ThemeProvider><PaletteProbe /></ThemeProvider>;

describe("TechnoEdge Green palette", () => {
  afterEach(() => { document.documentElement.removeAttribute("data-palette"); });

  it("reads html[data-palette]; the server snapshot knows no palette", () => {
    expect(getServerPaletteSnapshot()).toBe("default");
    expect(getPaletteSnapshot()).toBe("default");
    document.documentElement.setAttribute("data-palette", "green");
    expect(getPaletteSnapshot()).toBe("green");
    document.documentElement.setAttribute("data-palette", "something-else");
    expect(getPaletteSnapshot()).toBe("default");
  });

  it("follows a palette change on <html> without a reload; Green renders light and keeps the saved dark choice", async () => {
    localStorage.setItem("salescrm-theme", "dark");
    const container = document.createElement("div");
    document.body.appendChild(container);
    await act(async () => { createRoot(container).render(<PaletteApp />); });
    expect(paletteText(container)).toBe("default:dark:dark");
    await act(async () => { document.documentElement.setAttribute("data-palette", "green"); await Promise.resolve(); });
    expect(paletteText(container)).toBe("green:light:dark");
    expect(localStorage.getItem("salescrm-theme")).toBe("dark");
    await act(async () => { document.documentElement.removeAttribute("data-palette"); await Promise.resolve(); });
    expect(paletteText(container)).toBe("default:dark:dark");
  });

  it("starts in Green when the attribute is already there (the anti-flash script set it before paint)", async () => {
    document.documentElement.setAttribute("data-palette", "green");
    const container = document.createElement("div");
    document.body.appendChild(container);
    await act(async () => { createRoot(container).render(<PaletteApp />); });
    expect(paletteText(container)).toBe("green:light:light");
  });

  it("never writes data-palette itself (Apex owns that attribute)", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    await act(async () => { createRoot(container).render(<PaletteApp />); });
    expect(document.documentElement.hasAttribute("data-palette")).toBe(false);
  });
});
