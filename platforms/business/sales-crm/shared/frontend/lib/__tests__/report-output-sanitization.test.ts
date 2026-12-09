import { buildReportPdf, type ReportArtifact } from "../report-output";
import { pdfText } from "./pdf-text";

const CUID = "cmp6ux3a8002q13yg2xixkjkl";
const UUID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";

const dirty: ReportArtifact = {
  title: "Sales Dashboard",
  generatedAt: "2026-11-23T10:00:00.000Z",
  generatedBy: "Sudhir Admin",
  summary: { totalLeads: 3, ownerId: CUID, opportunityValue: "₹1,25,000", reference: CUID },
  context: { dashboardType: "Sales", userId: CUID, token: "STILL_ACTIVE", requestKey: "abc" },
  filters: { dateRange: "Today", idempotencyKey: "k-9", color: "#93C5FD" },
  sections: [
    {
      title: "Lead Funnel",
      rows: [{ id: CUID, ownerId: CUID, groupName: "Created / Cold", color: "#93C5FD", swatch: "#14B8A6", stages: ["Created", "Cold"], accent: "#3B82F6", status: "PRE_SALES", owner: UUID, code: "REQ-2026-0042" }],
    },
  ],
};

describe("the PDF builder is a last line of defence", () => {
  const text = pdfText(buildReportPdf(dirty));

  it("never prints an identifier, under any heading or in any cell", () => {
    expect(text).not.toContain(CUID);
    expect(text).not.toContain(UUID);
    expect(text).not.toMatch(/Owner Id|User Id|Id\b.*cmp6/);
    expect(text).not.toMatch(/Request Key|Idempotency/);
  });

  it("never prints a colour code or a colour column", () => {
    expect(text).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(text).not.toMatch(/\bColou?r\b|\bSwatch\b/);
  });

  it("keeps the readable content and writes tokens for people", () => {
    expect(text).toContain("Created / Cold");
    expect(text).toContain("Created, Cold");
    expect(text).toContain("Pre sales");
    expect(text).toContain("REQ-2026-0042"); // a legitimate business code stays
    expect(text).toContain("INR 1,25,000");
    expect(text).toContain("Total Leads");
  });

  it("prints no raw object, array or placeholder text", () => {
    expect(text).not.toMatch(/\[object Object\]|undefined|\bnull\b|\{|\}|\[|\]/);
    expect(text).not.toContain("â");
  });

  it("keeps the formal template: bordered pages, blue headings, footer", () => {
    const pdf = buildReportPdf(dirty);
    expect(pdf).toContain("0.09 0.27 0.55 RG"); // the blue border
    expect(pdf).toContain("0.09 0.27 0.55 rg"); // blue headings
    expect(pdf).toContain("0 0 0 rg"); // black body text
    expect(text).toContain("Sales CRM - Confidential");
  });
});
