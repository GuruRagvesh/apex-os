import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Card, DataTable } from "../components/analytics-ui";
import { TextDecoder as NodeDecoder, TextEncoder as NodeEncoder } from "util";
import { csvCell, exportFileName, tableFromElement, toCsv, toXlsx } from "../lib/table-export";

// jsdom has no TextEncoder; browsers do.
Object.assign(globalThis, { TextEncoder: globalThis.TextEncoder ?? NodeEncoder, TextDecoder: globalThis.TextDecoder ?? NodeDecoder });

describe("Sales Dashboard report download", () => {
  it("writes CSV with quoting and no spreadsheet formulas", () => {
    expect(csvCell('Acme, "Ltd"')).toBe('"Acme, ""Ltd"""');
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell(12)).toBe("12");
    expect(csvCell(null)).toBe("");
    expect(toCsv({ title: "T", columns: ["Person", "Leads"], rows: [["Asha", 3]] })).toBe("\uFEFFPerson,Leads\r\nAsha,3\r\n");
  });

  it("writes a zip workbook whose sheet holds the headings and rows, text never as a formula", () => {
    const bytes = toXlsx({ title: "Leads by Person", columns: ["Person", "Leads"], rows: [["=cmd", 4]] });
    expect([bytes[0], bytes[1]]).toEqual([0x50, 0x4B]);
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain("xl/worksheets/sheet1.xml");
    expect(text).toContain('<t xml:space="preserve">=cmd</t>');
    expect(text).toContain("<v>4</v>");
    expect(text).not.toContain("<f>");
  });

  it("names the file after the report and the day", () => {
    expect(exportFileName("Leads by Person", "xlsx", new Date(2026, 11, 22))).toBe("Leads-by-Person-2026-12-22.xlsx");
  });

  it("reads the card's table as shown, and the card offers Excel and CSV", async () => {
    const { container } = render(
      <Card title="Leads by Person" download="table">
        <DataTable caption="Leads by Person" empty="None" rowKey={(r) => r.name} rows={[{ name: "Asha", n: 3 }, { name: "Ravi", n: 1 }]}
          columns={[{ key: "p", label: "Person", render: (r) => <button type="button">{r.name}</button> }, { key: "n", label: "Leads", numeric: true, render: (r) => r.n }]} />
      </Card>,
    );
    const table = tableFromElement(container.querySelector("section"), "Leads by Person");
    expect(table).toEqual({ title: "Leads by Person", columns: ["Person", "Leads"], rows: [["Asha", 3], ["Ravi", 1]] });
    await userEvent.click(screen.getByRole("button", { name: "Download Leads by Person" }));
    expect(screen.getByRole("menuitem", { name: "Excel (.xlsx)" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "CSV (.csv)" })).toBeInTheDocument();
  });
});

describe("Shared report HTML file", () => {
  it("opens the live link and escapes the title", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { sharedReportHtml, sharedReportUrl } = require("../components/lead-reports/ShareReportButton");
    const url = sharedReportUrl("abc_123", "https://apex.example");
    expect(url).toBe("https://apex.example/shared/report/abc_123");
    const html = sharedReportHtml("<b>Activity</b>", url, "2026-12-29T06:00:00.000Z");
    expect(html).toContain('content="0;url=https://apex.example/shared/report/abc_123"');
    expect(html).toContain("&lt;b&gt;Activity&lt;/b&gt;");
    expect(html).not.toContain("<b>Activity</b>");
  });
});
