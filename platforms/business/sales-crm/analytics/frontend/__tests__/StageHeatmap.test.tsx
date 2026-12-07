import { readFileSync } from "fs";
import { join } from "path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { LifecycleGrid } from "../components/LifecycleParts";
import { ANALYTICS_STAGES } from "../lib/analytics-view";
import {
  HEATMAP_CELL_HEIGHT, HEATMAP_CELL_WIDTH, HEATMAP_GAP, HEATMAP_LABEL_COLUMN, HEATMAP_RADIUS, HEATMAP_STRONG_FROM,
  heatmapColumnCount, heatmapIntensity, heatmapTableWidth,
} from "../lib/heatmap-geometry";

const css = readFileSync(join(__dirname, "..", "styles", "analytics-production.module.css"), "utf8").replace(/\r\n/g, "\n");
const tokens = readFileSync(join(__dirname, "..", "..", "..", "shell", "frontend", "styles", "tokens.module.css"), "utf8").replace(/\r\n/g, "\n");

/** The declarations of the rule whose selector list is exactly `selector` (the last such rule wins, as in the cascade). */
function rule(selector: string): string {
  const escaped = selector.replace(/[.\[\]()*>:]/g, "\\$&");
  const all = [...css.matchAll(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, "g"))];
  return all.length ? all[all.length - 1][1].replace(/\/\*[\s\S]*?\*\//g, "") : "";
}

type Move = [string, string, number] | [string, string, number, "forward" | "backward"];
function makeData(stages: string[], transitions: Move[] = []) {
  return {
    filters: {},
    totalMovements: transitions.reduce((sum, [, , n]) => sum + n, 0),
    stages,
    transitions: transitions.map(([previousStage, newStage, movementCount, direction]) => ({
      employeeId: "e1", employeeName: "E", departmentId: "d1", departmentName: "D", previousStage, newStage, direction: direction ?? "forward", movementCount,
    })),
  } as any;
}
const stagesOf = (n: number) => Array.from({ length: n }, (_, i) => `S${i + 1}`);
const renderGrid = (data: any, hideZeros = false) => render(<LifecycleGrid data={data} onCell={jest.fn()} hideZeros={hideZeros} />);
const table = () => document.querySelector("table") as HTMLTableElement;
const cell = (previous: string, next: string) => screen.getByRole("button", { name: new RegExp(`^${previous} to ${next}:`) }) as HTMLButtonElement;

describe("Stage heatmap geometry", () => {
  it("uses the approved sizes: 104px label column, 56 x 44 cells, 3px gap, 6px radius", () => {
    expect([HEATMAP_LABEL_COLUMN, HEATMAP_CELL_WIDTH, HEATMAP_CELL_HEIGHT, HEATMAP_GAP, HEATMAP_RADIUS]).toEqual([104, 56, 44, 3, 6]);
    const button = rule(".numericHeatmap td button");
    expect(button).toMatch(/width: 56px/);
    expect(button).toMatch(/height: 44px/);
    expect(button).toMatch(/border-radius: 6px/);
    expect(rule(".heatmap td button")).toMatch(/box-sizing: border-box/);
    expect(rule(".heatmap")).toMatch(/border-spacing: 3px/);
    expect(rule(".numericHeatmap")).toMatch(/border-spacing: 3px/);
  });

  it("derives the table width from the real stage count: label + (stages + Total out) x cell + (columns + 1) x gap", () => {
    expect(heatmapColumnCount(17)).toBe(19);
    expect(heatmapTableWidth(17)).toBe(104 + 18 * 56 + 20 * 3);
    expect(heatmapTableWidth(17)).toBe(1172);
    expect(heatmapTableWidth(0)).toBe(104 + 56 + 3 * 3);
  });

  it("makes the width proportional: every extra stage adds exactly one cell and one gap", () => {
    for (const n of [1, 5, 12, 17, 25]) expect(heatmapTableWidth(n + 1) - heatmapTableWidth(n)).toBe(56 + 3);
    expect(heatmapTableWidth(5)).toBeLessThan(heatmapTableWidth(17));
    expect(heatmapTableWidth(25)).toBeGreaterThan(heatmapTableWidth(17));
  });

  it.each([3, 8, ANALYTICS_STAGES.length, 21])("renders a %i-stage table at the derived width with a colgroup that matches it", (n) => {
    renderGrid(makeData(stagesOf(n)));
    expect(table().style.width).toBe(`${heatmapTableWidth(n)}px`);
    const cols = Array.from(table().querySelectorAll("colgroup col")) as HTMLElement[];
    expect(cols).toHaveLength(heatmapColumnCount(n));
    expect(cols[0].style.width).toBe("104px");
    cols.slice(1).forEach((col) => expect(col.style.width).toBe("56px"));
    const sum = cols.reduce((total, col) => total + parseInt(col.style.width, 10), 0);
    expect(sum + (cols.length + 1) * HEATMAP_GAP).toBe(heatmapTableWidth(n));
  });

  it("falls back to the 17 standard stages when the response has none, at the 17-stage width", () => {
    renderGrid(makeData([]));
    expect(table().querySelectorAll("colgroup col")).toHaveLength(19);
    expect(table().style.width).toBe("1172px");
  });

  it("has no fixed legacy minimum width (1220px / 1240px), and a fixed table layout", () => {
    expect(css).not.toMatch(/min-width:\s*12[24]0px/);
    expect(rule(".heatmap")).not.toMatch(/min-width/);
    expect(rule(".numericHeatmap")).not.toMatch(/min-width/);
    expect(rule(".heatmap")).toMatch(/table-layout: fixed/);
  });

  it("adds no min-width or padding to the first column that could widen it past 104px", () => {
    expect(rule(".heatmap thead th:first-child")).not.toMatch(/min-width|padding|width/);
    expect(rule(".heatmap tbody th")).not.toMatch(/min-width|padding|width/);
    expect(rule(".heatmap th")).toMatch(/box-sizing: border-box/);
    expect(css).not.toMatch(/\.heatmap th \{[^}]*max-width/);
  });

  it("scrolls inside its own container only: the scroller is overflow-x auto, bounded to its parent, and nothing sets page overflow", () => {
    const scroll = rule(".heatmapScroll");
    expect(scroll).toMatch(/overflow-x: auto/);
    expect(scroll).toMatch(/max-width: 100%/);
    expect(scroll).toMatch(/min-width: 0/);
    expect(rule(".numericHeatmapCard")).toMatch(/min-width: 0/);
    expect(css).not.toMatch(/(?:body|html)[^{]*\{[^}]*overflow/);
  });

  it("does not stretch the table to the container, so there is no gap between labels and the first column", () => {
    renderGrid(makeData(stagesOf(4)));
    expect(table().style.width).toBe(`${heatmapTableWidth(4)}px`);
    expect(table().style.minWidth).toBe("");
  });
});

describe("Stage heatmap themes", () => {
  it("draws a zero cell from the theme's muted surface and muted text, never a fixed white or black", () => {
    const zero = rule(".heatmap td button.heatmapZero");
    expect(zero).toMatch(/background: var\(--color-surface-muted/);
    expect(zero).toMatch(/color: var\(--an-muted\)/);
    expect(zero).not.toMatch(/#(?:fff|ffffff|000|000000|f3f7fc|172033)\b|\bwhite\b|\bblack\b|rgb/i);
  });

  it("no longer paints any cell with an inline hex colour", () => {
    renderGrid(makeData(stagesOf(3), [["S1", "S2", 4]]));
    for (const button of Array.from(table().querySelectorAll("td button")) as HTMLElement[]) {
      expect(button.style.backgroundColor).toBe("");
      expect(button.style.color).toBe("");
    }
    expect(readFileSync(join(__dirname, "..", "components", "LifecycleParts.tsx"), "utf8")).not.toMatch(/#f3f7fc|#172033|rgba\(37, 99, 235/);
  });

  it("resolves the zero-cell token to a pale neutral in light and a dark surface in dark", () => {
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const light = tokens.match(/--color-surface-muted:\s*(#[0-9a-fA-F]{6})/)![1];
    const dark = tokens.match(/\[data-salescrm-theme="?dark"?\][^}]*?--color-surface-muted:\s*(#[0-9a-fA-F]{6})/)![1];
    expect(luminance(light)).toBeGreaterThan(0.9);
    expect(luminance(dark)).toBeLessThan(0.1);
    expect(dark.toLowerCase()).not.toBe("#ffffff");
  });

  it("gives a non-zero cell a theme-mixed fill and theme text, with inverse text only on the strongest fills", () => {
    expect(rule(".heatmap td button.heatmapHot")).toMatch(/color-mix\(in srgb, var\(--an-blue\) var\(--hm-intensity.*var\(--an-panel\)\)/);
    expect(rule(".heatmap td button.heatmapHot")).toMatch(/color: var\(--an-text\)/);
    expect(rule(".heatmap td button.heatmapStrong")).toMatch(/color: var\(--an-text-inverse\)/);
    expect(rule(".heatmap td button.heatmapZero")).not.toMatch(/color-mix/);
  });

  it("keeps meaningful intensity differences between non-zero cells and always above the zero cell", () => {
    expect(heatmapIntensity(0, 10)).toBe(0);
    const values = [1, 3, 5, 8, 10].map((count) => heatmapIntensity(count, 10));
    expect([...values].sort((a, b) => a - b)).toEqual(values);
    expect(new Set(values).size).toBe(values.length);
    expect(values[0]).toBeGreaterThanOrEqual(16);
    expect(values[values.length - 1]).toBe(100);
  });

  it("uses theme tokens for the direction borders (no fixed hex)", () => {
    for (const [name, token] of [["heatmapBackward", "--an-red"], ["heatmapConversion", "--an-green"], ["heatmapExit", "--an-orange"]]) {
      expect(rule(`.numericHeatmap td button.${name}`)).toBe(`\n  border: 2px solid var(${token});\n`);
    }
  });

  it("has theme-token hover and a visible keyboard focus ring that cannot change the geometry", () => {
    expect(rule(".heatmap td button:focus-visible")).toMatch(/outline: 2px solid var\(--an-blue\)/);
    expect(rule(".heatmap td button:focus-visible")).toMatch(/outline-offset/);
    expect(rule(".heatmap td button:not(:disabled):hover")).toMatch(/border-color: var\(--an-text\)/);
    expect(rule(".heatmap td button:not(:disabled):hover")).not.toMatch(/width|height|padding|border-width|transform/);
    expect(rule(".heatmapScroll:focus-visible")).toMatch(/outline/);
  });
});

describe("Stage heatmap data", () => {
  it("an all-zero matrix renders every cell as a disabled zero cell with its value and a label", () => {
    renderGrid(makeData(stagesOf(3)));
    const cells = Array.from(table().querySelectorAll("tbody td button")) as HTMLButtonElement[];
    expect(cells).toHaveLength(9);
    for (const button of cells) {
      expect(button).toBeDisabled();
      expect(button.className).toContain("heatmapZero");
      expect(button.className).not.toContain("heatmapHot");
      expect(button).toHaveTextContent("0");
      expect(button.getAttribute("aria-label")).toMatch(/: 0 movements, 0\.0 percent of outgoing movements$/);
      expect(button.style.getPropertyValue("--hm-intensity")).toBe("");
    }
  });

  it("one non-zero transition makes exactly that cell active and the rest zero", () => {
    const onCell = jest.fn();
    render(<LifecycleGrid data={makeData(stagesOf(3), [["S1", "S3", 5]])} onCell={onCell} />);
    const hot = cell("S1", "S3");
    expect(hot).toBeEnabled();
    expect(hot.className).toContain("heatmapHot");
    expect(hot.className).toContain("heatmapStrong");
    expect(hot).toHaveTextContent("5");
    expect(hot).toHaveTextContent("100.0%");
    expect(table().querySelectorAll("tbody td button:not(:disabled)")).toHaveLength(1);
    fireEvent.click(hot);
    expect(onCell).toHaveBeenCalledWith("S1", "S3");
    fireEvent.click(cell("S1", "S2"));
    expect(onCell).toHaveBeenCalledTimes(1);
  });

  it("multiple intensities scale the fill with the count, with the strongest cell flagged for inverse text", () => {
    renderGrid(makeData(stagesOf(3), [["S1", "S2", 1], ["S1", "S3", 4], ["S2", "S3", 10]]));
    const intensity = (previous: string, next: string) => parseInt(cell(previous, next).style.getPropertyValue("--hm-intensity"), 10);
    expect(intensity("S1", "S2")).toBeLessThan(intensity("S1", "S3"));
    expect(intensity("S1", "S3")).toBeLessThan(intensity("S2", "S3"));
    expect(intensity("S2", "S3")).toBe(100);
    expect(cell("S2", "S3").className).toContain("heatmapStrong");
    expect(cell("S1", "S2").className).not.toContain("heatmapStrong");
    expect(heatmapIntensity(10, 10)).toBeGreaterThanOrEqual(HEATMAP_STRONG_FROM);
  });

  it("marks backward, exit and conversion movements with their direction class", () => {
    const stages = ["Level 4", "Level 5", "Closed", "Cold"];
    renderGrid(makeData(stages, [["Level 5", "Level 4", 2, "backward"], ["Level 4", "Level 5", 3], ["Level 4", "Closed", 1]]));
    expect(cell("Level 5", "Level 4").className).toContain("heatmapBackward");
    expect(cell("Level 4", "Level 5").className).toContain("heatmapConversion");
    expect(cell("Level 4", "Closed").className).toContain("heatmapExit");
  });

  it("hides the zero values on request but keeps the cells and their labels", () => {
    renderGrid(makeData(stagesOf(2), [["S1", "S2", 2]]), true);
    expect(cell("S1", "S1")).toBeEmptyDOMElement();
    expect(cell("S1", "S2")).toHaveTextContent("2");
    expect(cell("S1", "S1").getAttribute("aria-label")).toContain("0 movements");
  });

  it.each([2, 6, 17])("a %i-stage matrix has matching row labels, column labels and cells with aligned totals", (n) => {
    const stages = stagesOf(n);
    renderGrid(makeData(stages, [[stages[0], stages[n - 1], 3], [stages[n - 1], stages[0], 2, "backward"]]));
    const columnHeaders = Array.from(table().querySelectorAll("thead th")).map((th) => th.textContent?.trim());
    expect(columnHeaders.slice(1, -1)).toEqual(stages);
    expect(columnHeaders[columnHeaders.length - 1]).toBe("Total out");
    const rows = Array.from(table().querySelectorAll("tbody tr"));
    expect(rows).toHaveLength(n + 1);
    stages.forEach((stage, index) => {
      expect(within(rows[index] as HTMLElement).getAllByRole("rowheader")[0]).toHaveTextContent(stage);
      expect(rows[index].querySelectorAll("td")).toHaveLength(n + 1);
    });
    expect(cell(stages[0], stages[n - 1])).toHaveTextContent("3");
    expect(cell(stages[n - 1], stages[0])).toHaveTextContent("2");
    expect(within(rows[0] as HTMLElement).getAllByRole("cell").pop()).toHaveTextContent("3out");
    expect(within(rows[n] as HTMLElement).getAllByRole("cell").pop()).toHaveTextContent("5total");
  });
});

describe("Stage heatmap accessibility", () => {
  it("keeps a real table with column and row headers and an explanation of rows (previous stage) and columns (new stage)", () => {
    renderGrid(makeData(stagesOf(3), [["S1", "S2", 1]]));
    expect(screen.getByRole("table")).toBeInTheDocument();
    const caption = table().querySelector("caption")!;
    expect(caption.textContent).toMatch(/each row is the previous stage and each column is the new stage/i);
    expect(caption.className).toContain("srOnly");
    expect(rule(".srOnly")).toMatch(/clip: rect\(0, 0, 0, 0\)/);
    expect(screen.getAllByRole("columnheader")).toHaveLength(3 + 2);
    expect(screen.getAllByRole("rowheader")).toHaveLength(3 + 1);
    table().querySelectorAll("thead th").forEach((th) => expect(th).toHaveAttribute("scope", "col"));
    table().querySelectorAll("tbody th").forEach((th) => expect(th).toHaveAttribute("scope", "row"));
  });

  it("labels every cell with its previous stage, new stage, count and share", () => {
    renderGrid(makeData(stagesOf(2), [["S1", "S2", 3], ["S1", "S1", 1]]));
    expect(cell("S1", "S2").getAttribute("aria-label")).toBe("S1 to S2: 3 movements, 75.0 percent of outgoing movements");
  });

  it("lets a keyboard reach the scroller and the active cells, without trapping focus (zero cells are disabled, not focusable)", () => {
    renderGrid(makeData(stagesOf(3), [["S1", "S2", 1]]));
    const region = screen.getByRole("region", { name: "Stage movement heatmap" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(region).toContainElement(table());
    cell("S1", "S2").focus();
    expect(cell("S1", "S2")).toHaveFocus();
    expect(cell("S1", "S1")).toBeDisabled();
    expect(table().querySelectorAll("[tabindex]:not([tabindex='0'])")).toHaveLength(0);
  });
});
