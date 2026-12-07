import { readFileSync } from "fs";
import { join } from "path";


const css = readFileSync(join(__dirname, "../../../shared/frontend/styles/dashboard.module.css"), "utf8");
const rule = (selector: string) => {
  const start = css.indexOf(`${selector} {`);
  return start < 0 ? "" : css.slice(start, css.indexOf("}", start));
};
// The shared dashboard stylesheet's spacing rules (the Today's Action Board and Owner Performance tests left with those components on
// 2026-11-26; the new blocks are covered in DashboardOverview.test.tsx).

describe("dashboard row spacing", () => {
  it("the Sales sections are spaced by one gap token, the same one the columns use, so vertical equals horizontal", () => {
    expect(rule(".dash-sections")).toMatch(/display:\s*flex/);
    expect(rule(".dash-sections")).toMatch(/flex-direction:\s*column/);
    expect(rule(".dash-sections")).toMatch(/gap:\s*var\(--space-6\)/);
    expect(rule(".dash-row")).toMatch(/gap:\s*var\(--space-6\)/);
  });

  it("no section carries a margin of its own, so a wrapping layout cannot double the gap", () => {
    for (const selector of [".dash-sections", ".dash-row", ".dash-kpi-strip"]) expect(rule(selector)).not.toMatch(/margin(-top|-bottom)?:\s*(?!0)/);
    expect(rule(".dash-kpi-strip-secondary")).not.toMatch(/margin-top:\s*var/);
    expect(rule(".dash-sections")).not.toMatch(/position:\s*absolute|margin[^;]*-\d/); // no absolute positioning or negative margins
  });

});
